import type { Issues } from './issues';
import type { Item, Recipe } from './model';
import { eq, isNegative, isZero, parseRational } from './rational';
import type { CorrectionsConfig, RawGameData, RawMachine } from './raw';

/**
 * The game data with one mod version's corrections applied (A114). A
 * correction that names nothing, or changes nothing, is an error: when a later
 * dataset already has the right value, its correction must go.
 */
export function correctGameData(
  data: RawGameData,
  corrections: CorrectionsConfig,
  issues: Issues,
): RawGameData {
  const parts = [...data.Parts];
  for (const [name, c] of Object.entries(corrections.parts)) {
    const at = parts.findIndex((p) => p.Name === name);
    const part = parts[at];
    if (!part) {
      issues.error('correction.unknownPart', `corrections.parts: unknown part "${name}"`);
      continue;
    }
    if (c.sinkPoints === undefined) continue;
    if (c.sinkPoints === part.SinkPoints)
      issues.error(
        'correction.redundant',
        `corrections.parts: "${name}" already sinks for ${c.sinkPoints}`,
      );
    parts[at] = { ...part, SinkPoints: c.sinkPoints };
  }

  const recipes = [...data.Recipes];
  for (const [name, c] of Object.entries(corrections.recipes)) {
    const named = recipes.filter((r) => r.Name === name);
    if (named.length !== 1) {
      issues.error(
        'correction.unknownRecipe',
        `corrections.recipes: "${name}" names ${named.length} recipes in game_data.json, not 1`,
      );
      continue;
    }
    const recipe = named[0]!;
    const flows = [...recipe.Parts];
    for (const [part, amount] of Object.entries(c.amounts)) {
      const where = `corrections.recipes: "${name}" ${part}`;
      const i = flows.findIndex((f) => f.Part === part);
      const was = flows[i] && parseRational(flows[i].Amount);
      const now = parseRational(amount);
      if (!was) issues.error('correction.unknownPart', `${where}: not a part of the recipe`);
      else if (!now || isZero(now) || isNegative(now) !== isNegative(was))
        issues.error(
          'correction.amount',
          `${where}: "${amount}" must be a number signed as before`,
        );
      else if (eq(was, now)) issues.error('correction.redundant', `${where}: is already ${amount}`);
      else flows[i] = { ...flows[i]!, Amount: amount };
    }
    recipes[recipes.indexOf(recipe)] = { ...recipe, Parts: flows };
  }

  for (const { tier, recipes: names } of corrections.recipeTiers)
    for (const name of names) {
      const where = `corrections.recipeTiers: "${name}"`;
      // The dataset gives a few pairs of heater rows one name; both unlock with the heater.
      const named = recipes.filter((r) => r.Name === name);
      if (!named.length)
        issues.error('correction.unknownRecipe', `${where} is not a recipe in game_data.json`);
      else if (named.every((r) => r.Tier === tier))
        issues.error('correction.redundant', `${where} is already tier ${tier}`);
      else for (const r of named) recipes[recipes.indexOf(r)] = { ...r, Tier: tier };
    }

  return {
    ...data,
    Parts: parts,
    Recipes: recipes,
    Machines: correctMachines(data.Machines, corrections, issues),
  };
}

function correctMachines(
  dataset: RawMachine[],
  corrections: CorrectionsConfig,
  issues: Issues,
): RawMachine[] {
  const machines = [...dataset];
  for (const [name, { powerMW }] of Object.entries(corrections.machinePower)) {
    const where = `corrections.machinePower: "${name}"`;
    const at = machines.findIndex((m) => m.Name === name);
    const machine = machines[at];
    if (!machine) {
      issues.error('correction.unknownMachine', `${where} is not a machine in game_data.json`);
      continue;
    }
    // The dataset signs power the other way: negative is drawn.
    if (Number(machine.AveragePower) === -powerMW)
      issues.error('correction.redundant', `${where} already has ${powerMW} MW`);
    machines[at] = { ...machine, AveragePower: String(-powerMW) };
  }

  for (const [name, cost] of Object.entries(corrections.buildCosts?.costs ?? {})) {
    const where = `corrections.buildCosts: "${name}"`;
    const now = Object.entries(cost).map(([Part, n]) => ({ Part, Amount: String(n) }));
    let found = false;
    let changed = false;
    machines.forEach((machine, at) => {
      const { before, own, after } = costOf(machine, name);
      if (!own?.length) return;
      found = true;
      const was = own.map((c) => `${c.Part} ${c.Amount.replace(/^-/, '')}`).sort();
      if (
        was.join() ===
        now
          .map((c) => `${c.Part} ${c.Amount}`)
          .sort()
          .join()
      )
        return;
      changed = true;
      machines[at] = { ...machine, Cost: [...before, ...now, ...after] };
    });
    if (!found)
      issues.error('correction.unknownMachine', `${where} is not a machine or a part of one`);
    else if (!changed) issues.error('correction.redundant', `${where} already costs that`);
  }
  return machines;
}

/** Splits a machine's cost around what `name` costs in it: the machine itself, or a labelled part. */
function costOf(machine: RawMachine, name: string) {
  const isLabel = (c: { Amount: string }) => {
    const amount = parseRational(c.Amount);
    return amount !== undefined && isZero(amount);
  };
  const cost = machine.Cost;
  const start =
    machine.Name === name ? 0 : cost.findIndex((c) => c.Part === name && isLabel(c)) + 1;
  if (start === 0 && machine.Name !== name) return { before: [], own: null, after: [] };
  const next = cost.findIndex((c, i) => i >= start && isLabel(c));
  const end = next < 0 ? cost.length : next;
  return { before: cost.slice(0, start), own: cost.slice(start, end), after: cost.slice(end) };
}

/**
 * Gives renamed parts, and the recipes named after them, the name this mod
 * version shows. Runs last: everything before it goes by the dataset's names.
 */
export function showNames(
  items: Item[],
  recipes: Recipe[],
  corrections: CorrectionsConfig,
  issues: Issues,
): void {
  const shown = new Map(
    Object.entries(corrections.parts).flatMap(([name, c]) =>
      c.shownAs === undefined ? [] : [[name, c.shownAs] as const],
    ),
  );
  for (const list of [items, recipes])
    for (const x of list) {
      const name = shown.get(x.name);
      if (name === undefined) continue;
      x.datasetName = x.name;
      x.name = name;
    }
  const names = new Set<string>();
  for (const i of items) {
    if (names.has(i.name))
      issues.error('correction.name', `corrections.parts: two items would show as "${i.name}"`);
    names.add(i.name);
  }
}
