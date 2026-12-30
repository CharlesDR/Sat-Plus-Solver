/**
 * MV-9 on every mod version: no recipe's tier is before its building's, and
 * the Modeler add-on's batch list never offers a part before this rule can
 * make it, so the web app's max tier and the add-on agree.
 */
import { readFileSync } from 'node:fs';
import type { Model } from '@sps/data';
import { buildModel } from '@sps/data/build';
import { compareTiers, producible, recipeExclusion } from '@sps/solver';
import { beforeAll, describe, expect, test } from 'vitest';
import { modVersions, readInputs } from './build-data';

const groups = JSON.parse(
  readFileSync(new URL('../apps/modeler-addon/src/batch-groups.json', import.meta.url), 'utf8'),
) as { tiers: { tier: number; groups: { name: string; parts: string[] }[] }[] };

const major = (tier: string) => Number(tier.split('-')[0]);

describe.each(modVersions())('%s: building unlocks (MV-9)', (version) => {
  let model: Model;
  beforeAll(() => {
    model = buildModel(readInputs(version)).model!;
  });
  const tierOf = (name: string) => {
    const r = model.recipes.filter((x) => x.name === name && x.source === 'dataset');
    expect(r, name).toHaveLength(1);
    return r[0]!.tier;
  };

  test('a recipe is no earlier than its building', () => {
    expect(tierOf('Simple Power Shard')).toBe('5-0'); // Chemical Reactor
    expect(major(tierOf('Reinforced Iron Plate'))).toBe(1); // Assembler
    expect(major(tierOf('Tin Plate'))).toBe(1);
    expect(tierOf('Crushed Caterium')).toBe('1-5'); // Sorter, corrected
    expect(major(tierOf('Bread'))).toBe(1); // Cooking Hub: Basic Farming costs Reinforced Iron Plate
    expect(tierOf('Potato')).toBe('2-1'); // the Harvester Module's research costs crops grown from seeds
    expect(tierOf('Mycelia')).toBe('2-1');
    expect(tierOf('Dirt Seed Extractor')).toBe('2-1');
    expect(major(tierOf('Lime Slug (Breeding)'))).toBe(2); // Slug Hatchery: Bronze Frame, Zinc Plates
    expect(tierOf('Lime Egg (Terrarium)')).toBe('3-1'); // Slug Terrarium: Brass Pipes
    expect(
      recipeExclusion(
        model.recipes.find((r) => r.name === 'Simple Power Shard')!,
        { maxTier: '4-9' },
      ),
    ).toBe('tier');
  });

  test('the add-on lists no part before the rule can make it', () => {
    // As the add-on's list does, a part picked up by hand (a node's ore, a plant, remains) is there from the start.
    const nodes = new Set(model.nodes.map((n) => n.resource));
    const made = new Set(
      model.recipes
        .filter((r) => r.kind !== 'extraction')
        .flatMap((r) => r.outputs.map((o) => o.item)),
    );
    const byHand = model.items
      .filter((i) => i.form === 'solid' && (nodes.has(i.id) || !made.has(i.id)))
      .map((i) => i.id);
    const standard = model.recipes.filter((r) => !r.alternate);
    const first = new Map<string, number>();
    for (const t of [...new Set(standard.map((r) => r.tier))].sort(compareTiers))
      for (const item of producible(
        standard.filter((r) => compareTiers(r.tier, t) <= 0),
        byHand,
      ))
        if (!first.has(item)) first.set(item, major(t));
    const early = groups.tiers.flatMap(({ tier, groups: gs }) =>
      gs.flatMap((g) =>
        g.parts
          .filter((p) => tier < (first.get(p) ?? 0))
          .map((p) => `${p}: T${tier}, made from T${first.get(p)}`),
      ),
    );
    expect(early).toEqual([]);
  });
});
