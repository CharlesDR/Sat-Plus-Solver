/**
 * "Add batch of parts": one full machine for each part a tier unlocks.
 *
 * A part is in tier N when its own tier says so and a production recipe that
 * Modeler knows, unlocked by tier N, makes it as its main output. Each such
 * recipe is scored by the scarcity-weighted raws of the chain that makes
 * 1/min of the part with it as the last step (the Optimal objective at the web
 * app's defaults), every recipe upstream limited to tier N as well, and with
 * "Include alts" the alternates unlocked by then. The lowest score wins; ties
 * go to the basic recipe, then the earlier tier, then the name. A part none of
 * whose recipes can be scored keeps its first recipe in that order and says
 * why: what the recipe data can't make by then, or a fluid it would leave.
 *
 * The scores depend only on the recipe data, so `batchPicks` runs once per
 * version when the add-on is built and the pop-up reads its table.
 */
import { MW_ITEM_ID, type Model, type Recipe } from '@sps/data';
import { compareTiers, createSolver, type LpBackend } from '@sps/solver';
import { createWorld, factorySolveRequest } from '@sps/world';
import { namesOf, type Save } from './outpost';

export interface BatchPart {
  item: string;
  part: string;
  /** The recipe as Modeler names it. */
  recipe: string;
  machine: string;
  alt: boolean;
  /** False when no recipe of the part can be made from raws by this tier. */
  scored: boolean;
  /** Why it isn't scored, in words. */
  why?: string;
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

const major = (t: string) => Number(t.split('-')[0]);

export async function batchPicks(
  model: Model,
  version: string,
  backend: LpBackend,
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
  const out: BatchTier[] = [];
  for (const N of [...new Set(tiers.map(major))].sort((a, b) => a - b)) {
    const maxTier = tiers.filter((t) => major(t) === N).at(-1)!;
    const unlocked = (r: Recipe) => compareTiers(r.tier, maxTier) <= 0;
    const tier: BatchTier = { tier: N, basic: [], alts: [] };
    for (const alts of [false, true]) {
      const why = explainer(model, (r) => unlocked(r) && (alts || !r.alternate), itemName, N);
      for (const it of model.items) {
        if (major(it.tier) !== N || it.form === 'virtual' || it.id === MW_ITEM_ID) continue;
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
        const scored: { r: Recipe; cost: number }[] = [];
        let failed: { r: Recipe; diagnostics: string[] } | undefined;
        for (const r of candidates) {
          const world = createWorld('', version);
          const f = world.factories[0]!;
          f.request = {
            targets: [{ item: it.id, rate: 1 }],
            objectives: ['scarcity'],
            alternates: alts,
            recipes: { [r.id]: true },
            maxTier,
          };
          const base = factorySolveRequest(world, model, f.id);
          // This recipe is the last step: nothing else may make the part.
          const exclude = new Set(base.recipes?.exclude ?? []);
          for (const x of model.recipes)
            if (x.id !== r.id && x.outputs.some((o) => o.item === it.id)) exclude.add(x.id);
          const res = await solver.solve({
            ...base,
            targets: [{ item: it.id, rate: 1 }],
            recipes: { ...base.recipes, exclude: [...exclude].sort() },
          });
          if (res.status === 'ok' && res.objectiveValue !== undefined)
            scored.push({ r, cost: res.objectiveValue });
          else
            failed ??= {
              r,
              diagnostics: res.diagnostics.flatMap((d) =>
                d.code === 'infeasible'
                  ? d.relaxations.flatMap((x) => (x.kind === 'surplus' ? [x.item] : []))
                  : [],
              ),
            };
        }
        // Stable sort: equal scores keep the candidates' order (basic, earlier tier, name).
        scored.sort((a, b) => a.cost - b.cost);
        const pick = scored[0]?.r ?? candidates[0]!;
        const part: BatchPart = {
          item: it.id,
          part: itemName(it.id),
          recipe: pick.datasetName ?? pick.name,
          machine: machineName.get(pick.machine) ?? pick.machine,
          alt: pick.alternate === true,
          scored: scored.length > 0,
        };
        if (!scored.length) part.why = why(failed!.r, failed!.diagnostics);
        (alts ? tier.alts : tier.basic).push(part);
      }
    }
    const byName = (a: BatchPart, b: BatchPart) => (a.part < b.part ? -1 : a.part > b.part ? 1 : 0);
    tier.basic.sort(byName);
    tier.alts.sort(byName);
    if (tier.basic.length || tier.alts.length) out.push(tier);
  }
  return { version, tiers: out };
}

/**
 * Says why a recipe's chain can't be made by tier N: the items behind its
 * inputs that no allowed recipe makes (the fewest over each input's makers),
 * or the fluids it would have to leave over.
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
  return (r: Recipe, leftovers: string[]): string => {
    const causes = new Set<string>();
    for (const i of r.inputs)
      if (!reach.has(i.item)) for (const x of roots(i.item, new Set())) causes.add(x);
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
    return said.slice(0, 3).join('; ');
  };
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
