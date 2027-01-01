/**
 * The rule BagelSolve's batch list follows (MV-9, MA-12), shared by its test
 * (buildingTiers.test.ts) and the sweep after a mod update (batch-sweep.ts).
 */
import { readFileSync } from 'node:fs';
import type { Model } from '@sps/data';
import { compareTiers, producible } from '@sps/solver';

export interface BatchGroups {
  tiers: { tier: number; groups: { name: string; parts: string[] }[] }[];
  intermediates: string[];
  leftOut: { why: string; parts: string[] }[];
}

export const BATCH_GROUPS = new URL('../apps/modeler-addon/src/batch-groups.json', import.meta.url);

export function readBatchGroups(): BatchGroups {
  return JSON.parse(readFileSync(BATCH_GROUPS, 'utf8')) as BatchGroups;
}

export const major = (tier: string) => Number(tier.split('-')[0]);

/**
 * The first major tier each item can be made in from standard recipes. A part
 * no recipe makes (a plant, remains) is picked up from the start; a raw waits
 * for its miner.
 */
export function firstTiers(model: Model): Map<string, number> {
  const made = new Set(model.recipes.flatMap((r) => r.outputs.map((o) => o.item)));
  const byHand = model.items.filter((i) => i.form === 'solid' && !made.has(i.id)).map((i) => i.id);
  const standard = model.recipes.filter((r) => !r.alternate);
  const first = new Map<string, number>();
  for (const t of [...new Set(standard.map((r) => r.tier))].sort(compareTiers))
    for (const item of producible(
      standard.filter((r) => compareTiers(r.tier, t) <= 0),
      byHand,
    ))
      if (!first.has(item)) first.set(item, major(t));
  return first;
}

/** The dataset's production recipes, each by the part it makes as its main output. */
export function mainOutputRecipes(model: Model): Map<string, Model['recipes']> {
  const out = new Map<string, Model['recipes']>();
  for (const r of model.recipes)
    if (r.kind === 'production' && !r.heater && r.source === 'dataset') {
      const p = r.outputs[0]!.item;
      out.set(p, [...(out.get(p) ?? []), r]);
    }
  return out;
}
