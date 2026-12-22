import type { Issues } from './issues';
import type { Item, Machine, Recipe } from './model';
import { parseRational, toNumber } from './rational';
import type { InGameChecksConfig, RawGameData } from './raw';

/**
 * Compares the built recipes with what was read in game on this mod version
 * (AR-4). A difference is an error: the dataset or a correction is wrong, and
 * only a newer look in the game changes a check.
 */
export function checkInGame(
  { checks }: InGameChecksConfig,
  data: RawGameData,
  items: readonly Item[],
  machines: Iterable<Machine>,
  recipes: readonly Recipe[],
  issues: Issues,
): void {
  const partName = new Map(items.map((i) => [i.id, i.datasetName ?? i.name]));
  const machineName = new Map([...machines].map((m) => [m.id, m.name]));
  for (const c of checks) {
    const named = recipes.filter((r) => (r.datasetName ?? r.name) === c.recipe);
    if (named.length !== 1) {
      issues.error('inGame.recipe', `"${c.recipe}" names ${named.length} recipes, not 1`);
      continue;
    }
    const recipe = named[0]!;
    const differs = (what: string, inGame: unknown, planned: unknown) =>
      issues.error(
        'inGame.differs',
        `${c.recipe}: ${what} is ${String(inGame)} in game (${c.checked}), ${String(planned)} in the data`,
      );
    const rates = new Map([
      ...recipe.inputs.map((f) => [partName.get(f.item)!, -f.rate] as const),
      ...recipe.outputs.map((f) => [partName.get(f.item)!, f.rate] as const),
    ]);
    for (const [part, rate] of Object.entries(c.perMin ?? {})) {
      const planned = rates.get(part);
      if (planned === undefined || Math.abs(planned - rate) > 1e-9 * Math.abs(rate))
        differs(`${part} per minute`, rate, planned);
    }
    if (c.batchSeconds !== undefined) {
      const batch = parseRational(data.Recipes.find((r) => r.Name === c.recipe)!.BatchTime);
      if (!batch || toNumber(batch) !== c.batchSeconds)
        differs('the batch in seconds', c.batchSeconds, batch && toNumber(batch));
    }
    if (c.machine !== undefined && machineName.get(recipe.machine) !== c.machine)
      differs('the machine', c.machine, machineName.get(recipe.machine));
  }
}
