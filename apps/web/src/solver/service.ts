/**
 * What the solver worker does, without the worker plumbing, so it runs in
 * Node tests with the same model and backend types.
 */
import { MW_ITEM_ID, type Model } from '@sps/data';
import {
  factoryGraph,
  layoutFactoryGraph,
  type GraphLabels,
  type LayoutEngine,
  type SubFactoryFlow,
} from '@sps/graph';
import {
  bestNodeRates,
  compareTiers,
  producible,
  rawResources,
  sizeNetwork,
  summarizePlan,
  buildBill,
  wholeBuildings,
  type Solver,
} from '@sps/solver';
import {
  addSite,
  addTweak,
  createSolveCache,
  DEFAULT_PIPE_CAPACITIES,
  importModeler,
  manualEntries,
  markAllBuilt,
  modelerNetwork,
  parseModeler,
  resolveWorld,
  scaleUp,
  writeModeler,
  sizePowerPlant,
  switchModVersion,
  type Factory,
  type FactoryResult,
  type ResolveOptions,
  type SolveFactory,
  type World,
  type WorldResult,
} from '@sps/world';
import type { SavedCaches } from './cacheStore';
import type { FactoryPool } from './pool';
import { modelerSheet } from './modeler';
import type {
  Catalog,
  CatalogItem,
  CatalogResource,
  FocusPlan,
  ModelerImported,
  SolveProgress,
  ImportPreviews,
  ShortfallOption,
  ShortfallPreview,
  PlanSize,
  SwapPreview,
  WorldSolved,
  WorldSolveRequest,
  WorldSummary,
} from './protocol';

export interface SolverService {
  dataHash: string;
  catalog: Catalog;
  /**
   * Resolves the whole world (§T5.2), memoizing factory solves across calls,
   * and returns its summary plus the focused factory's plan and flowchart.
   * `onProgress` hears each factory as it starts.
   */
  solve(request: WorldSolveRequest, onProgress?: (p: SolveProgress) => void): Promise<WorldSolved>;
  /** Fills the caches from a previous visit's, for the same model data (A90). */
  seed(saved: SavedCaches): void;
  /** The caches as they stand, to keep across reloads (A90). */
  snapshot(): SavedCaches;
}

/** Memoized factory solves kept between world solves; the oldest go first. */
const CACHE_LIMIT = 500;

/**
 * `layout` lays out flowcharts for the Modeler export (A58); the worker
 * passes its own ELK, so the main thread never runs it. With `pool`, factory
 * solves run side by side on its workers (S2); results are the same.
 * `models` gives another SF+ mod version's model, or undefined for one this
 * build lacks, so a version switch can compare (A111).
 */
export function createSolverService(
  solver: Solver,
  layout?: LayoutEngine,
  pool?: FactoryPool,
  models: (version: string | undefined) => Promise<Model | undefined> = async () => undefined,
): SolverService {
  const { model, backend } = solver;
  const labels = modelLabels(model);
  const cache = createSolveCache();
  const solveFactory: SolveFactory = pool ? (r) => pool.solve(r) : (r) => solver.solve(r);
  const concurrency = pool?.size ?? 1;
  return {
    dataHash: model.meta.dataHash,
    catalog: modelCatalog(model),
    seed(saved) {
      if (saved.dataHash !== model.meta.dataHash) return;
      // Saved entries go first, so this visit's newer solves stay newest.
      const now = [...cache];
      cache.clear();
      for (const [k, v] of [...saved.solves, ...now]) cache.set(k, v);
      solver.seedCosts(saved.costs);
    },
    snapshot: () => ({
      dataHash: model.meta.dataHash,
      solves: [...cache],
      costs: solver.costEntries(),
    }),
    async solve(request, onProgress) {
      const { focus, action } = request;
      let { world } = request;
      // A version switch (A111) edits the world first; the rest solves the edited one.
      let switched: WorldSolved['switched'];
      if (action?.kind === 'switch-version') {
        const out = switchModVersion(
          world,
          action.version,
          model,
          await models(world.meta.modVersion),
        );
        world = out.world;
        switched = { dropped: out.dropped, changed: out.changed };
      }
      // The pool starts once a world has factories that can solve side by side.
      if (world.factories.length > 1) pool?.warm();
      const names = new Map(world.factories.map((f) => [f.id, f.name]));
      const options: ResolveOptions = {
        concurrency,
        ...(onProgress
          ? { onProgress: (p) => onProgress({ ...p, factory: names.get(p.factory) ?? p.factory }) }
          : {}),
      };
      let result: WorldResult;
      let edited: World | undefined;
      let previews: SwapPreview[] | undefined;
      let importPreviews: ImportPreviews | undefined;
      let shortfallPreview: ShortfallPreview | undefined;
      let imported: ModelerImported | undefined;
      let sfmd: string | undefined;
      if (action?.kind === 'import-modeler') {
        // A57: parse (a malformed file throws, so the world is left as it was), size, import, mark as built.
        const save = parseModeler(action.text);
        const sizing = await sizeNetwork(modelerNetwork(save, model), backend);
        if (sizing.status !== 'ok')
          throw new Error(`The Modeler save could not be sized (${sizing.status}).`);
        const made = importModeler(world, save, model, { sizing });
        result = await resolveWorld(made.world, model, solveFactory, cache, options);
        const ids = new Set(made.factories);
        edited = markAllBuilt(
          made.world,
          result.factories.filter((f) => ids.has(f.id)),
          model.meta.dataHash,
          action.at,
        ).world;
        imported = { factories: made.factories, report: made.report, inferred: made.inferred };
      } else if (action?.kind === 'size-power') {
        const sized = await sizePowerPlant(
          world,
          model,
          solveFactory,
          action.factoryId,
          cache,
          options,
        );
        result = sized.result;
        edited = sized.world;
      } else result = await resolveWorld(world, model, solveFactory, cache, options);
      if (action?.kind === 'preview-swaps') {
        previews = [];
        for (const to of action.candidates) {
          const swapped = addTweak(world, action.factoryId, {
            kind: 'swap',
            from: action.from,
            to,
          });
          const r = await resolveWorld(swapped, model, solveFactory, cache, { concurrency });
          const f = r.factories.find((x) => x.id === action.factoryId);
          if (!f) throw new Error(`Unknown factory "${action.factoryId}".`);
          previews.push({
            recipe: to,
            status: f.status,
            machines: f.machines,
            consumptionMW: f.power.consumptionMW,
            extraction: f.extraction.map((e) => ({ item: e.item, rate: e.rate })),
          });
        }
      }
      if (action?.kind === 'preview-imports') {
        const factory = world.factories.find((x) => x.id === action.factoryId);
        const now = result.factories.find((x) => x.id === action.factoryId);
        if (!factory || !now) throw new Error(`Unknown factory "${action.factoryId}".`);
        importPreviews = { before: planSize(now), after: [] };
        for (const item of action.items) {
          const importing: World = {
            ...world,
            factories: world.factories.map((x) =>
              x.id === factory.id
                ? { ...x, unassignedImports: [...x.unassignedImports, { item }] }
                : x,
            ),
          };
          const r = await resolveWorld(importing, model, solveFactory, cache, { concurrency });
          const f = r.factories.find((x) => x.id === action.factoryId)!;
          importPreviews.after.push({ item, ...planSize(f) });
        }
      }
      if (action?.kind === 'preview-shortfall') {
        const short = result.shortfalls.find(
          (x) => x.factory === action.factoryId && x.item === action.item,
        );
        if (!short) throw new Error(`No shortfall of "${action.item}" at "${action.factoryId}".`);
        const opts = { concurrency };
        const grown = await resolveWorld(
          scaleUp(world, [short.factory, ...short.upstream]),
          model,
          solveFactory,
          cache,
          opts,
        );
        const site = addSite(world, short.item, short.consumers, action.site);
        const sited = await resolveWorld(site.world, model, solveFactory, cache, opts);
        shortfallPreview = {
          factory: short.factory,
          item: short.item,
          scaleUp: shortfallOption(result, grown, short.item),
          newSite: shortfallOption(result, sited, short.item),
        };
      }
      if (action?.kind === 'export-modeler') {
        if (!layout) throw new Error('Modeler export needs a layout engine.');
        const nested = action.factoryId === undefined;
        const chosen = nested
          ? result.factories
          : result.factories.filter((f) => f.id === action.factoryId);
        if (chosen.length === 0) throw new Error(`Unknown factory "${action.factoryId}".`);
        const sheets = [];
        for (const f of chosen) {
          const graph = focusPlan(model, labels, f, result).graph;
          // A manual plan's own counts (A36); its result rounds a heater's to whole heaters.
          const manual = world.factories.find((x) => x.id === f.id)?.manual;
          const entries = manual?.enabled ? manualEntries(manual) : f.plan;
          const counts = new Map(entries.map((e) => [e.recipe, e.machines]));
          const placed = await layoutFactoryGraph(graph, layout);
          sheets.push(modelerSheet(f.id, graph, placed, nested, counts));
        }
        sfmd = writeModeler(world, sheets, model);
      }
      for (const key of cache.keys()) {
        if (cache.size <= CACHE_LIMIT) break;
        cache.delete(key);
      }
      const f = focus !== undefined ? result.factories.find((x) => x.id === focus) : undefined;
      const built = (id: string) => builtCounts(world.factories.find((x) => x.id === id));
      const plan: FocusPlan | undefined = f && focusPlan(model, labels, f, result, built(f.id));
      return {
        world: summarizeWorld(result, model, built),
        ...(plan ? { focus: plan } : {}),
        ...(edited ? { edited } : {}),
        ...(previews ? { previews } : {}),
        ...(importPreviews ? { importPreviews } : {}),
        ...(shortfallPreview ? { shortfallPreview } : {}),
        ...(imported ? { imported } : {}),
        ...(sfmd !== undefined ? { sfmd } : {}),
        ...(switched ? { edited: world, switched } : {}),
      };
    },
  };
}

/**
 * The focused factory's plan and flowchart. A manual plan's missing inputs
 * (A36) are listed apart from its imports, as the flowchart draws them. Its
 * sub-factories (A53) are boxes, with what flows between them and it in
 * `world`.
 */
export function focusPlan(
  model: Model,
  labels: GraphLabels,
  f: FactoryResult,
  world?: Pick<WorldResult, 'factories' | 'links'>,
  built?: ReadonlyMap<string, number>,
): FocusPlan {
  const plan = summarizePlan(model, f.result, built);
  const flows = (from: string, to: string) =>
    (world?.links ?? [])
      .filter((l) => l.from === from && l.to === to && l.delivered > 0)
      .map((l) => ({ item: l.item, rate: l.delivered }));
  const children: SubFactoryFlow[] = (f.children ?? []).map((id) => ({
    id,
    name: world?.factories.find((x) => x.id === id)?.name ?? id,
    inputs: flows(f.id, id),
    outputs: flows(id, f.id),
  }));
  const made = factoryGraph(f.result, labels, f.manual?.missing, children);
  // A target node shows For links and Kept when the factory keeps some (A92).
  const split = new Map((f.targets ?? []).filter((t) => t.kept > 0).map((t) => [t.item, t]));
  const graph = split.size
    ? {
        ...made,
        nodes: made.nodes.map((n) => {
          const t = n.kind === 'target' && n.item !== undefined ? split.get(n.item) : undefined;
          return t ? { ...n, split: { forLinks: t.forLinks, kept: t.kept } } : n;
        }),
      }
    : made;
  if (!f.manual) return { factoryId: f.id, plan, graph };
  const lacking = new Map(f.manual.missing.map((m) => [m.item, m.rate]));
  const name = new Map(plan.imports.map((i) => [i.item, i.name]));
  return {
    factoryId: f.id,
    plan: {
      ...plan,
      imports: plan.imports
        .map((i) => ({ ...i, rate: i.rate - (lacking.get(i.item) ?? 0) }))
        .filter((i) => i.rate > 1e-9 * Math.max(1, i.rate + (lacking.get(i.item) ?? 0))),
    },
    graph,
    manual: {
      missing: f.manual.missing.map((m) => ({
        item: m.item,
        name: name.get(m.item) ?? m.item,
        rate: m.rate,
      })),
    },
  };
}

/** A factory's build mark as whole buildings per recipe group (A44), for To expand (TI-1). */
function builtCounts(factory: Factory | undefined): Map<string, number> | undefined {
  if (!factory?.built) return undefined;
  const counts = new Map<string, number>();
  for (const e of factory.built.entries)
    counts.set(e.recipe, (counts.get(e.recipe) ?? 0) + wholeBuildings(e.machines));
  return counts;
}

/**
 * The world result without each factory's full solve result (it stays in
 * the worker), with each factory's buildings to place (TI-1).
 */
function summarizeWorld(
  result: WorldResult,
  model: Pick<Model, 'machines' | 'items'>,
  built: (id: string) => ReadonlyMap<string, number> | undefined = () => undefined,
): WorldSummary {
  return {
    ...result,
    factories: result.factories.map((f) => {
      const { result: solved, ...rest } = f;
      const groups = solved.recipes.map((r) => ({
        machine: r.machine,
        count: r.machinesCeil,
        recipe: r.id,
      }));
      return {
        ...rest,
        buildings: buildBill(model, groups, built(f.id)).buildings,
        diagnostics: [...solved.diagnostics],
        ...(solved.minerSupply ? { minerSupply: solved.minerSupply.map((m) => ({ ...m })) } : {}),
      };
    }),
  };
}

/** Item and machine display names for the flowchart. */
export function modelLabels(model: Model): GraphLabels {
  const item = new Map(model.items.map((i) => [i.id, i.name]));
  const machine = new Map(model.machines.map((m) => [m.id, m.name]));
  return { item: (id) => item.get(id), machine: (id) => machine.get(id) };
}

const byName =
  <T extends { id: string }>(name: (x: T) => string) =>
  (a: T, b: T) =>
    name(a).localeCompare(name(b), 'en') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Items a target can name: every recipe output except power (MW). */
export function targetCatalog(model: Model): CatalogItem[] {
  // Each item's tier is the lowest max tier it can be made at from raw
  // resources with standard recipes (T2): the Targets picker hides items
  // above max tier (UX-17). An item no tier can make keeps its lowest recipe tier.
  const tier = new Map<string, string>();
  for (const r of model.recipes)
    for (const o of r.outputs) {
      const t = tier.get(o.item);
      if (t === undefined || compareTiers(r.tier, t) < 0) tier.set(o.item, r.tier);
    }
  const standard = model.recipes.filter((r) => !r.alternate);
  const made = new Set<string>();
  for (const t of [...new Set(standard.map((r) => r.tier))].sort(compareTiers)) {
    const upTo = standard.filter((r) => compareTiers(r.tier, t) <= 0);
    for (const item of producible(upTo, made))
      if (!made.has(item)) {
        made.add(item);
        if (tier.has(item)) tier.set(item, t);
      }
  }
  const name = new Map(model.items.map((i) => [i.id, i.name]));
  return model.items
    .filter((i) => tier.has(i.id) && i.id !== MW_ITEM_ID)
    .map((i) => ({
      id: i.id,
      name: i.name,
      tier: tier.get(i.id)!,
      ...(i.per ? { per: name.get(i.per) ?? i.per } : {}),
    }))
    .sort(byName((c) => c.name));
}

/** Raw resources for the resource-limits editor (A33). */
function resourceCatalog(model: Model): CatalogResource[] {
  const item = new Map(model.items.map((i) => [i.id, i]));
  const best = bestNodeRates(model);
  return rawResources(model)
    .map((r) => ({
      id: r.item,
      name: item.get(r.item)?.name ?? r.item,
      fluid: item.get(r.item)?.form === 'fluid',
      limited: r.limited,
      ...(r.limited
        ? {
            nodes: model.nodes
              .filter((n) => n.resource === r.item)
              .map((n) => ({ id: n.id, count: n.count, rate: best.get(n.id) ?? 0 })),
          }
        : {}),
    }))
    .sort(byName((r) => r.name));
}

export function modelCatalog(model: Model): Catalog {
  const item = new Map(model.items.map((i) => [i.id, i.name]));
  const machine = new Map(model.machines.map((m) => [m.id, m.name]));
  const name = (id: string) => item.get(id) ?? id;
  const fluidTier = model.recipes
    .filter((r) => r.route?.fluid)
    .map((r) => r.tier)
    .sort(compareTiers)[0];
  const tiers = [...new Set(model.recipes.map((r) => r.tier))]
    .filter((t) => /^\d+-\d+$/.test(t) && t !== '0-0')
    .sort(compareTiers);
  return {
    targets: targetCatalog(model),
    items: model.items
      .filter((i) => i.id !== MW_ITEM_ID)
      .map((i) => ({ id: i.id, name: i.name }))
      .sort(byName((c) => c.name)),
    recipes: model.recipes
      .map((r) => ({
        id: r.id,
        name: r.name,
        machine: machine.get(r.machine) ?? r.machine,
        alternate: r.alternate,
        tier: r.tier,
        ...(r.unlock ? { unlock: r.unlock } : {}),
        ...(r.supersededAt !== undefined ? { supersededAt: r.supersededAt } : {}),
        ...(r.family !== undefined ? { family: r.family } : {}),
        products: r.outputs.filter((o) => o.item !== MW_ITEM_ID).map((o) => name(o.item)),
        outputs: r.outputs.filter((o) => o.item !== MW_ITEM_ID).map((o) => o.item),
      }))
      .sort(byName((r) => r.name)),
    nodes: model.nodes
      .map((n) => ({
        id: n.id,
        label: `${name(n.resource)} (${n.purity})`,
        purity: n.purity,
        count: n.count,
      }))
      .sort(byName((n) => n.label)),
    resources: resourceCatalog(model),
    tiers,
    ...(fluidTier !== undefined ? { minerFluidTier: fluidTier } : {}),
    fluids: model.items
      .filter((i) => i.form === 'fluid')
      .map((i) => i.id)
      .sort(),
    belts: model.beltCapacities.map((b) => ({ ...b })),
    pipes: Object.entries(DEFAULT_PIPE_CAPACITIES).map(([tier, perMin]) => ({
      tier: Number(tier),
      perMin,
    })),
    areas: (model.areas ?? []).map((a) => ({ ...a })),
    itemAreas: Object.fromEntries(
      model.items.flatMap((i) => (i.area !== undefined ? [[i.id, i.area]] : [])),
    ),
  };
}

/** A factory's size, as a suggested import compares it (A91). */
function planSize(f: FactoryResult): PlanSize {
  return {
    status: f.status,
    recipes: f.plan.length,
    machines: f.machines,
    resources: f.extraction
      .filter((e) => e.rate > 0)
      .map((e) => e.item)
      .sort(),
  };
}

/** What a shortfall fix's world adds to the world as it is (A92). */
function shortfallOption(now: WorldResult, after: WorldResult, item: string): ShortfallOption {
  const sum = (r: WorldResult, f: (x: FactoryResult) => number) =>
    r.factories.reduce((t, x) => t + f(x), 0);
  const nodes = (r: WorldResult) => r.nodePool.reduce((t, n) => t + n.used, 0);
  const before = new Map(now.factories.map((f) => [f.id, f.machines]));
  return {
    machines: sum(after, (f) => f.machines) - sum(now, (f) => f.machines),
    consumptionMW:
      sum(after, (f) => f.power.consumptionMW) - sum(now, (f) => f.power.consumptionMW),
    nodes: nodes(after) - nodes(now),
    grows: after.factories
      .filter((f) => f.machines > (before.get(f.id) ?? 0) + 1e-9)
      .map((f) => f.id)
      .sort(),
    overPool: after.nodePool
      .filter((n) => n.overAllocated)
      .map((n) => n.node)
      .sort(),
    stillShort: after.shortfalls.filter((s) => s.item === item).reduce((t, s) => t + s.missing, 0),
  };
}
