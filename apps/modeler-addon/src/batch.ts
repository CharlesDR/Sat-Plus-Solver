/**
 * "Add batch of parts": one full machine for each part ticked in the pop-up.
 *
 * The parts, their tiers and their groups are Charles's list
 * (batch-groups.json): a part is in the first tier it can really be made in,
 * by its machine's unlock and the inputs it can't avoid. Its candidates are
 * the production recipes that Modeler knows, unlocked by its tier N, that make
 * it as their main output. Each such recipe is scored by the scarcity-weighted raws of
 * the chain that makes 1/min of the part with it as the last step (the Optimal
 * objective at the web app's defaults), every recipe upstream limited to tier
 * N as well, and with "Include alts" the alternates unlocked by then. The
 * lowest score wins; ties go to the basic recipe, then the earlier tier, then
 * the name.
 *
 * A recipe whose chain can't be made by tier N is scored again with help: the
 * items behind it that nothing makes by then come in from outside (Water
 * before its extractor, hunted remains, Sulfur gathered by hand), and any
 * fluid may be left over. Charles listed every such part in its own tier
 * (2026-12-28), so these parts stay, flagged with what they need. A recipe
 * that can't be scored even so (a fluid only made from its own package) goes
 * after the others.
 *
 * The pop-up can leave out parts that are fluids, intermediates and recipes
 * that run in the Packager, so each part also carries its best recipe outside
 * the Packager.
 *
 * The scores depend only on the recipe data, so `batchPicks` runs once per
 * version when the add-on is built and the pop-up reads its table.
 */
import { MW_ITEM_ID, type Model, type Recipe } from '@sps/data';
import { compareTiers, createSolver, type LpBackend } from '@sps/solver';
import { createWorld, factorySolveRequest } from '@sps/world';
import groupList from './batch-groups.json';
import { namesOf, type Save } from './outpost';

/** The pop-up's tree: per tier, named groups of part ids, and the parts that are intermediates. */
export interface BatchGroups {
  tiers: { tier: number; groups: { name: string; parts: string[] }[] }[];
  intermediates: string[];
  /** Parts a recipe makes that are left out on purpose, with why (checked in tooling/buildingTiers.test.ts). */
  leftOut: { why: string; parts: string[] }[];
}

export const GROUPS: BatchGroups = groupList;

export interface BatchPick {
  /** The recipe as Modeler names it. */
  recipe: string;
  machine: string;
  alt: boolean;
  /** Runs in the Packager. */
  packager: boolean;
  /** False when its chain can't be made from raws by this tier alone. */
  scored: boolean;
  /** What it needs from outside the tier, or why it can't be scored, in words. */
  why?: string;
}

export interface BatchPart extends BatchPick {
  item: string;
  part: string;
  /** Its group in the pop-up's tree. */
  group: string;
  /** The part is a liquid or a gas. */
  fluid: boolean;
  /** An in-between product (crushed ore, molten metal, seed...), hidden unless asked for. */
  intermediate: boolean;
  /** When the pick runs in the Packager: the best recipe that doesn't (absent: none does). */
  other?: BatchPick;
}

export interface BatchTier {
  tier: number;
  basic: BatchPart[];
  alts: BatchPart[];
}

export interface BatchPicks {
  version: string;
  tiers: BatchTier[];
}

/** SF+'s Packager. */
const PACKAGER = 'a-i-fluid-packer';

/** Big enough for any 1/min chain, finite so the LP stays bounded. */
const OUTSIDE_CAP = 1e6;

const major = (t: string) => Number(t.split('-')[0]);

interface Scored {
  r: Recipe;
  /** Scarcity score; Infinity when it can't be scored even with help. */
  cost: number;
  /** Scored within the tier, with no help. */
  strict: boolean;
  why?: string;
}

export async function batchPicks(
  model: Model,
  version: string,
  backend: LpBackend,
  groups: BatchGroups = GROUPS,
): Promise<BatchPicks> {
  const names = namesOf(model);
  const solver = createSolver(model, backend);
  const machineName = new Map(model.machines.map((m) => [m.id, m.name]));
  const itemName = (id: string) => names.itemName.get(id) ?? id;
  const tiers = [...new Set(model.recipes.map((r) => r.tier))]
    .filter((t) => /^\d+-\d+$/.test(t))
    .sort(compareTiers);
  const known = (r: Recipe) =>
    r.source === 'dataset' && names.recipe.get(r.datasetName ?? r.name) === r;
  const items = new Map(model.items.map((i) => [i.id, i]));
  const intermediate = new Set(groups.intermediates);
  const out: BatchTier[] = [];
  for (const { tier: N, groups: gs } of groups.tiers) {
    const maxTier = tiers.filter((t) => major(t) <= N).at(-1);
    if (!maxTier) continue;
    const unlocked = (r: Recipe) => compareTiers(r.tier, maxTier) <= 0;
    const tier: BatchTier = { tier: N, basic: [], alts: [] };
    for (const alts of [false, true]) {
      const explain = explainer(model, (r) => unlocked(r) && (alts || !r.alternate), itemName, N);
      const score = async (it: string, r: Recipe): Promise<Scored> => {
        const world = createWorld('', version);
        const f = world.factories[0]!;
        f.request = {
          targets: [{ item: it, rate: 1 }],
          objectives: ['scarcity'],
          alternates: alts,
          recipes: { [r.id]: true },
          maxTier,
        };
        const base = factorySolveRequest(world, model, f.id);
        // This recipe is the last step: nothing else may make the part.
        const exclude = new Set(base.recipes?.exclude ?? []);
        for (const x of model.recipes)
          if (x.id !== r.id && x.outputs.some((o) => o.item === it)) exclude.add(x.id);
        const req = {
          ...base,
          targets: [{ item: it, rate: 1 }],
          recipes: { ...base.recipes, exclude: [...exclude].sort() },
        };
        const res = await solver.solve(req);
        if (res.status === 'ok' && res.objectiveValue !== undefined)
          return { r, cost: res.objectiveValue, strict: true };
        const leftovers = res.diagnostics.flatMap((d) =>
          d.code === 'infeasible'
            ? d.relaxations.flatMap((x) => (x.kind === 'surplus' ? [x.item] : []))
            : [],
        );
        const outside = explain.causes(r);
        const helped = await solver.solve({
          ...req,
          avoidFluidByproducts: false,
          imports: [...(req.imports ?? []), ...outside.map((item) => ({ item, cap: OUTSIDE_CAP }))],
        });
        if (helped.status === 'ok' && helped.objectiveValue !== undefined)
          return {
            r,
            cost: helped.objectiveValue,
            strict: false,
            why: explain.text(r, leftovers),
          };
        return { r, cost: Infinity, strict: false, why: explain.text(r, leftovers, true) };
      };
      for (const g of gs)
        for (const id of g.parts) {
          const it = items.get(id);
          // A part this version of the recipe data doesn't have.
          if (!it || it.form === 'virtual' || it.id === MW_ITEM_ID) continue;
          const candidates = model.recipes
            .filter(
              (r) =>
                r.kind === 'production' &&
                !r.heater &&
                known(r) &&
                r.outputs[0]?.item === it.id &&
                unlocked(r) &&
                (alts || !r.alternate),
            )
            .sort(
              (a, b) =>
                Number(a.alternate ?? false) - Number(b.alternate ?? false) ||
                compareTiers(a.tier, b.tier) ||
                (a.name < b.name ? -1 : 1),
            );
          if (!candidates.length) continue;
          const ranked: Scored[] = [];
          for (const r of candidates) ranked.push(await score(it.id, r));
          // Stable sort: equal scores keep the candidates' order (basic, earlier tier, name).
          ranked.sort((a, b) => Number(b.strict) - Number(a.strict) || a.cost - b.cost);
          const pickOf = (s: Scored): BatchPick => {
            const p: BatchPick = {
              recipe: s.r.datasetName ?? s.r.name,
              machine: machineName.get(s.r.machine) ?? s.r.machine,
              alt: s.r.alternate === true,
              packager: s.r.machine === PACKAGER,
              scored: s.strict,
            };
            if (s.why) p.why = s.why;
            return p;
          };
          const part: BatchPart = {
            item: it.id,
            part: itemName(it.id),
            group: g.name,
            fluid: it.form === 'fluid',
            intermediate: intermediate.has(it.id),
            ...pickOf(ranked[0]!),
          };
          if (part.packager) {
            const other = ranked.find((s) => s.r.machine !== PACKAGER);
            if (other) part.other = pickOf(other);
          }
          (alts ? tier.alts : tier.basic).push(part);
        }
    }
    if (tier.basic.length || tier.alts.length) out.push(tier);
  }
  return { version, tiers: out };
}

/**
 * Says why a recipe's chain can't be made by tier N: the items behind its
 * inputs that no allowed recipe makes (the fewest over each input's makers),
 * or the fluids it would have to leave over. The same items are what scoring
 * with help brings in from outside.
 */
function explainer(
  model: Model,
  allowed: (r: Recipe) => boolean,
  itemName: (id: string) => string,
  N: number,
) {
  const recipes = model.recipes.filter(allowed);
  const makers = new Map<string, Recipe[]>();
  for (const r of recipes)
    for (const o of r.outputs) makers.set(o.item, [...(makers.get(o.item) ?? []), r]);
  const reach = new Set<string>();
  for (let changed = true; changed;) {
    changed = false;
    for (const r of recipes)
      if (r.inputs.every((i) => reach.has(i.item)))
        for (const o of r.outputs)
          if (!reach.has(o.item)) {
            reach.add(o.item);
            changed = true;
          }
  }
  const LOOP = '';
  const memo = new Map<string, Set<string>>();
  const roots = (item: string, stack: Set<string>): Set<string> => {
    const known = memo.get(item);
    if (known) return known;
    if (stack.has(item)) return new Set([LOOP]);
    const ms = makers.get(item) ?? [];
    if (!ms.length) {
      const res = new Set([item]);
      memo.set(item, res);
      return res;
    }
    stack.add(item);
    let best: Set<string> | undefined;
    const real = (s: Set<string>) => [...s].filter((x) => x !== LOOP).length;
    for (const r of ms) {
      const u = new Set<string>();
      for (const i of r.inputs)
        if (!reach.has(i.item)) for (const x of roots(i.item, stack)) u.add(x);
      if (!best || real(u) < real(best) || (real(u) === real(best) && u.size < best.size)) best = u;
    }
    stack.delete(item);
    const res = best ?? new Set([LOOP]);
    if (!res.has(LOOP)) memo.set(item, res);
    return res;
  };
  const first = (item: string) =>
    model.recipes
      .filter((r) => r.outputs.some((o) => o.item === item))
      .map((r) => r.tier)
      .sort(compareTiers)[0];
  const causesOf = (r: Recipe) => {
    const causes = new Set<string>();
    for (const i of r.inputs)
      if (!reach.has(i.item)) for (const x of roots(i.item, new Set())) causes.add(x);
    return causes;
  };
  return {
    /** The items behind the recipe's inputs that nothing allowed makes. */
    causes: (r: Recipe) => [...causesOf(r)].filter((c) => c !== LOOP).sort(),
    text: (r: Recipe, leftovers: readonly string[], failed = false): string => {
      const causes = causesOf(r);
      const said: string[] = [];
      for (const x of [...causes].filter((c) => c !== LOOP).sort()) {
        const t = first(x);
        said.push(
          t
            ? `needs ${itemName(x)}, first made at T${major(t)}`
            : `needs ${itemName(x)}, which no recipe makes`,
        );
      }
      if (!said.length && causes.has(LOOP))
        said.push(`by T${N} it is only made from its own package or product`);
      for (const x of leftovers) said.push(`leaves ${itemName(x)}, a fluid nothing uses by T${N}`);
      if (!said.length) said.push(`can't be made from raws by T${N}`);
      const text = said.slice(0, 3).join('; ');
      return failed ? `can't be scored: ${text}` : text;
    },
  };
}

/** The pop-up's choices: what the Include options let in, and the parts ticked. */
export interface BatchOptions {
  /** Alternate recipes too. Default false. */
  alts?: boolean;
  /** Parts that are liquids or gases. Default false. */
  fluids?: boolean;
  /** Recipes that run in the Packager. Default false. */
  packager?: boolean;
  /** Parts marked as intermediates. Default false. */
  intermediates?: boolean;
  /** The parts ticked, by id. Absent: every part the options let in. */
  items?: readonly string[];
}

/**
 * The parts the pop-up adds, from every tier, each on the recipe it shows:
 * fluids and intermediates only when let in, and a Packager pick swapped for
 * the part's best other recipe (or the part left out) unless Packager recipes
 * are. The Java side mirrors this.
 */
export function chooseParts(picks: BatchPicks, o: BatchOptions): BatchPart[] {
  const ticked = o.items ? new Set(o.items) : undefined;
  return picks.tiers.flatMap((t) =>
    (o.alts ? t.alts : t.basic).flatMap((p) => {
      if (ticked && !ticked.has(p.item)) return [];
      if (p.fluid && !o.fluids) return [];
      if (p.intermediate && !o.intermediates) return [];
      const pick: BatchPart =
        p.packager && !o.packager && p.other
          ? {
              item: p.item,
              part: p.part,
              group: p.group,
              fluid: p.fluid,
              intermediate: p.intermediate,
              ...p.other,
            }
          : p;
      if (pick.packager && !o.packager) return [];
      return [pick];
    }),
  );
}

/**
 * Adds one machine per part to Outpost `o`, Max 1, unlinked, after the
 * nodes it holds, ordered by machine and then part. Returns the new indexes.
 */
export function addBatch(save: Save, o: number, parts: readonly BatchPart[]): number[] {
  const kids = save.Data.filter((n) => n.Parent === o);
  const left = kids.length ? Math.min(...kids.map((n) => n.X)) : 0;
  const bottom = kids.length ? Math.max(...kids.map((n) => n.Y)) : 0;
  const order = [...parts].sort((a, b) =>
    a.machine < b.machine
      ? -1
      : a.machine > b.machine
        ? 1
        : a.part < b.part
          ? -1
          : a.part > b.part
            ? 1
            : 0,
  );
  return order.map(
    (p, k) =>
      save.Data.push({
        Name: p.recipe,
        X: Math.round(left + (k % 8) * 300),
        Y: Math.round(bottom + 300 + Math.floor(k / 8) * 200),
        Parent: o,
        Max: '1',
        Inputs: {},
      }) - 1,
  );
}
