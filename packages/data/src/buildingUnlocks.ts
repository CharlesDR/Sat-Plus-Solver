/**
 * Building and research unlocks (MV-9, MA-6): the max tier never offers a
 * recipe before it can be made. A building unlocks at its dataset tier, at a
 * whole tier corrected in data/building-unlocks.json, or, when MAM research
 * unlocks it, when that research can be done: the MAM is built, every part it
 * costs can be made and the research before it in its tree is done. A recipe
 * whose building comes in a later major tier takes the building's tier. A
 * recipe that research unlocks before its own tier comes earlier, once its
 * research is done, its building is placed and each of its inputs can be made.
 * A raw counts once it can be mined (its miner, module and any fluid the miner
 * takes), not picked up by hand. The Modeler add-on's batch list follows the
 * same rule, so both products agree on a part's tier.
 */
import { tierKey } from './context';
import type { Issues } from './issues';
import type { Item, Machine, Recipe } from './model';
import type { BuildingUnlocksConfig, RawMachine } from './raw';

const FILE = 'data/building-unlocks.json';

type Tier = readonly [number, number];
const NEVER: Tier = [Infinity, Infinity];
const cmp = (a: Tier, b: Tier) => a[0] - b[0] || a[1] - b[1];
const latest = (ts: Iterable<Tier>): Tier => {
  let best: Tier = [0, 0];
  for (const t of ts) if (cmp(t, best) > 0) best = t;
  return best;
};
const earliest = (ts: Iterable<Tier>): Tier => {
  let best = NEVER;
  for (const t of ts) if (cmp(t, best) < 0) best = t;
  return best;
};
const show = (t: Tier) => `${t[0]}-${t[1]}`;

export interface BuildingUnlock {
  /** `"<major>-<minor>"`. */
  tier: string;
  /** Where the tier comes from: the dataset, a correction or research. */
  why: string;
}

export interface BuildingUnlocksResult {
  /** Machine id → when it can be placed. */
  machines: Map<string, BuildingUnlock>;
  /** Recipes whose tier the building raised, by name, with the tier before. */
  raised: { recipe: string; from: string; to: string }[];
  /** Recipes research unlocks before their own tier, by name, with the tier before. */
  lowered: { recipe: string; from: string; to: string; research: string }[];
}

/**
 * Raises each recipe's tier to its building's, in place. `recipes` hold their
 * own tiers (dataset, overrides and corrections already applied).
 */
export function applyBuildingUnlocks(
  config: BuildingUnlocksConfig,
  rawMachines: ReadonlyMap<string, RawMachine>,
  machines: readonly Machine[],
  items: readonly Item[],
  recipes: Recipe[],
  issues: Issues,
): BuildingUnlocksResult {
  const itemId = new Map(items.map((i) => [i.name, i.id]));
  const machineName = new Map(machines.map((m) => [m.id, m.name]));
  const datasetTier = (name: string): Tier => tierKey(rawMachines.get(name)?.Tier ?? '0-0');

  // ---- Check the file against the dataset. ----
  for (const [name, t] of Object.entries(config.tiers)) {
    if (!rawMachines.has(name))
      issues.error('buildings.unknownMachine', `${FILE}: tiers names unknown machine "${name}"`);
    else if (datasetTier(name)[0] === tierKey(t.tier)[0])
      issues.error(
        'buildings.redundant',
        `${FILE}: "${name}" is already tier ${t.tier[0]} in the dataset; only a whole tier is corrected`,
      );
    if (config.machines[name])
      issues.error('buildings.twice', `${FILE}: "${name}" has both a tier and research`);
  }
  for (const [research, { costs, after }] of Object.entries(config.research)) {
    for (const part of costs)
      if (!itemId.has(part))
        issues.error(
          'buildings.unknownPart',
          `${FILE}: research "${research}" costs unknown part "${part}"`,
        );
    for (const r of after ?? [])
      if (!config.research[r])
        issues.error(
          'buildings.unknownResearch',
          `${FILE}: research "${research}" comes after unknown research "${r}"`,
        );
  }
  const usedResearch = new Set<string>();
  const byName = new Map<string, Recipe[]>();
  for (const r of recipes) {
    const n = r.datasetName ?? r.name;
    byName.set(n, [...(byName.get(n) ?? []), r]);
  }
  for (const [name, needs] of Object.entries(config.recipes)) {
    if (!byName.has(name))
      issues.error('buildings.unknownRecipe', `${FILE}: recipes names unknown recipe "${name}"`);
    for (const r of [needs].flat()) {
      usedResearch.add(r);
      if (!config.research[r])
        issues.error(
          'buildings.unknownResearch',
          `${FILE}: "${name}" needs unknown research "${r}"`,
        );
    }
  }
  for (const [name, needs] of Object.entries(config.machines)) {
    if (!rawMachines.has(name))
      issues.error('buildings.unknownMachine', `${FILE}: machines names unknown machine "${name}"`);
    for (const r of needs.flat()) {
      usedResearch.add(r);
      if (!config.research[r])
        issues.error(
          'buildings.unknownResearch',
          `${FILE}: "${name}" needs unknown research "${r}"`,
        );
    }
  }
  usedResearch.add(config.handPicked.plot);
  for (const todo = [...usedResearch]; todo.length > 0;)
    for (const r of config.research[todo.pop()!]?.after ?? [])
      if (!usedResearch.has(r)) {
        usedResearch.add(r);
        todo.push(r);
      }
  if (!config.research[config.handPicked.plot])
    issues.error(
      'buildings.unknownResearch',
      `${FILE}: handPicked plot "${config.handPicked.plot}" is not research`,
    );
  for (const name of config.breeding)
    if (!rawMachines.has(name))
      issues.error('buildings.unknownMachine', `${FILE}: breeding names unknown machine "${name}"`);
  for (const name of config.handPicked.machines)
    if (!config.machines[name])
      issues.error(
        'buildings.handPicked',
        `${FILE}: handPicked machine "${name}" is not under machines`,
      );
  for (const r of Object.keys(config.research))
    if (!usedResearch.has(r))
      issues.error('buildings.unusedResearch', `${FILE}: research "${r}" unlocks nothing`);

  // ---- Earliest tier of each item, building tiers and research together (a fixpoint). ----
  const makers = new Map<string, Recipe[]>();
  const used = recipes.filter((r) => !r.heater);
  for (const r of used)
    for (const o of r.outputs) makers.set(o.item, [...(makers.get(o.item) ?? []), r]);
  const avail = new Map<string, Tier>();
  // Only what no recipe makes is there from the start (picked up in the world); a raw waits for its miner.
  for (const it of items) if (it.form === 'solid' && !makers.has(it.id)) avail.set(it.id, [0, 0]);
  const at = (item: string) => avail.get(item) ?? NEVER;
  const handPicked = new Set(config.handPicked.machines);
  const mam = tierKey(config.mam);
  const research = (name: string, seen: readonly string[] = []): Tier => {
    const r = config.research[name];
    if (!r || seen.includes(name)) return NEVER;
    return latest([
      mam,
      ...r.costs.map((p) => costAt(itemId.get(p) ?? '')),
      ...(r.after ?? []).map((a) => research(a, [...seen, name])),
    ]);
  };
  const recipeResearch = (r: Recipe): Tier | undefined => {
    const needs = config.recipes[r.datasetName ?? r.name];
    if (needs === undefined) return undefined;
    return typeof needs === 'string' ? research(needs) : earliest(needs.map((n) => research(n)));
  };
  const machineAt = (name: string): Tier => {
    const needs = config.machines[name];
    const fixed = config.tiers[name];
    if (fixed) return tierKey(fixed.tier);
    if (!needs) return datasetTier(name);
    return latest(
      needs.map((n) => (typeof n === 'string' ? research(n) : earliest(n.map((x) => research(x))))),
    );
  };
  /** A research cost; a crop can be grown on a plain plot and picked by hand. */
  const costAt = (item: string): Tier => {
    const byHand = (makers.get(item) ?? []).filter(
      (r) =>
        !r.alternate && r.outputs[0]?.item === item && handPicked.has(machineName.get(r.machine)!),
    );
    if (byHand.length === 0) return at(item);
    const plot = research(config.handPicked.plot);
    return earliest([
      at(item),
      ...byHand.map((r) => latest([plot, ...r.inputs.map((x) => at(x.item))])),
    ]);
  };
  const given = new Map(recipes.map((r) => [r, tierKey(r.tier)]));
  /** Its own tier, or its research's where that is earlier. */
  const ownTier = (r: Recipe): Tier => {
    const t = given.get(r) ?? tierKey(r.tier);
    const res = recipeResearch(r);
    return res && cmp(res, t) < 0 ? res : t;
  };
  const breeding = new Set(config.breeding);
  const breeds = (r: Recipe) => breeding.has(machineName.get(r.machine)!);
  /** A recipe's earliest tier; an input made by a loop that takes this recipe's product (slug breeding) is a starter. */
  const recipeAt = (r: Recipe): Tier => {
    const main = r.outputs[0]?.item;
    const inputs = r.inputs.map((x) => {
      // A slug and its egg breed each other: either is a starter. Packing and unpacking is no such loop.
      const loop = breeds(r)
        ? (makers.get(x.item) ?? []).filter(
            (m) => breeds(m) && m.inputs.some((y) => y.item === main),
          )
        : [];
      return earliest([
        at(x.item),
        ...loop.map((m) => latest([ownTier(m), machineAt(machineName.get(m.machine)!)])),
      ]);
    });
    return latest([ownTier(r), machineAt(machineName.get(r.machine)!), ...inputs]);
  };
  /** Makes the item only from what was made from it, as unpacking does. */
  const roundTrip = (x: Recipe, item: string) =>
    x.inputs.length > 0 &&
    x.inputs.every((y) =>
      (makers.get(y.item) ?? [])
        .filter((m) => !m.alternate)
        .every((m) => m.inputs.some((z) => z.item === item)),
    );
  for (let changed = true; changed;) {
    changed = false;
    for (const r of used)
      for (const o of r.outputs) {
        // Standard recipes, and alternates only for an item no standard recipe makes from something else.
        if (
          r.alternate &&
          (makers.get(o.item) ?? []).some((x) => !x.alternate && !roundTrip(x, o.item))
        )
          continue;
        const t = recipeAt(r);
        if (cmp(t, at(o.item)) < 0) {
          avail.set(o.item, t);
          changed = true;
        }
      }
  }

  // ---- Each building's unlock, and the recipes it raises. ----
  const out: BuildingUnlocksResult = { machines: new Map(), raised: [], lowered: [] };
  for (const m of machines) {
    const t = machineAt(m.name);
    const fixed = config.tiers[m.name];
    const needs = config.machines[m.name];
    if (t === NEVER || !Number.isFinite(t[0])) {
      issues.error(
        'buildings.never',
        `${FILE}: the research for "${m.name}" costs parts no recipe can make`,
      );
      continue;
    }
    out.machines.set(m.id, {
      tier: show(t),
      why: fixed
        ? `corrected: ${fixed.reason}`
        : needs
          ? `MAM research ${needs.map((n) => (typeof n === 'string' ? n : n.join(' or '))).join(' + ')}`
          : 'dataset',
    });
  }
  // A recipe research unlocks earlier: when its research is done, its building placed and its inputs made.
  const lowered = new Map<Recipe, Tier>();
  for (const r of recipes) {
    const res = recipeResearch(r);
    if (!res || cmp(res, given.get(r)!) >= 0) continue;
    const t = recipeAt(r);
    if (cmp(t, given.get(r)!) < 0) lowered.set(r, t);
  }
  for (const [r, t] of lowered) {
    const needs = config.recipes[r.datasetName ?? r.name]!;
    out.lowered.push({
      recipe: r.name,
      from: r.tier,
      to: show(t),
      research: [needs].flat().join(' or '),
    });
    r.tier = show(t);
  }
  out.lowered.sort((a, b) => a.recipe.localeCompare(b.recipe, 'en'));
  for (const r of recipes) {
    const b = out.machines.get(r.machine);
    // Whole tiers only, as Max tier picks them: inside a tier the dataset numbers milestones its own way.
    if (!b || tierKey(b.tier)[0] <= tierKey(r.tier)[0]) continue;
    out.raised.push({ recipe: r.name, from: r.tier, to: b.tier });
    r.tier = b.tier;
  }
  out.raised.sort((a, b) => a.recipe.localeCompare(b.recipe, 'en'));
  return out;
}
