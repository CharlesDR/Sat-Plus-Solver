import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Model } from '@sps/data';
import { describe, expect, it } from 'vitest';
import { chooseParts, GROUPS, type BatchPart, type BatchPicks } from './batch';

const root = join(import.meta.dirname, '..', '..', '..');
const model = (v: string) =>
  JSON.parse(readFileSync(join(root, 'data', 'generated', v, 'model.json'), 'utf8')) as Model;

describe('batch groups', () => {
  it('lists each part once, by an id the recipe data has', () => {
    const ids = GROUPS.tiers.flatMap((t) => t.groups.flatMap((g) => g.parts));
    expect(new Set(ids).size).toBe(ids.length);
    const known = new Set(
      ['2026.4.842', '2026.4.651'].flatMap((v) => model(v).items.map((i) => i.id)),
    );
    expect(ids.filter((id) => !known.has(id))).toEqual([]);
    expect(GROUPS.intermediates.filter((id) => !ids.includes(id))).toEqual([]);
  });

  it('keeps the tiers in order, with no empty group', () => {
    const tiers = GROUPS.tiers.map((t) => t.tier);
    expect(tiers).toEqual([...tiers].sort((a, b) => a - b));
    expect(GROUPS.tiers.flatMap((t) => t.groups).filter((g) => !g.parts.length)).toEqual([]);
  });
});

describe('chooseParts', () => {
  const part = (item: string, more: Partial<BatchPart> = {}): BatchPart => ({
    item,
    part: item,
    group: 'G',
    fluid: false,
    intermediate: false,
    recipe: item,
    machine: 'Constructor',
    alt: false,
    packager: false,
    scored: true,
    ...more,
  });
  const picks: BatchPicks = {
    version: 'v',
    tiers: [
      {
        tier: 0,
        basic: [part('a'), part('ore', { intermediate: true })],
        alts: [part('a', { alt: true })],
      },
      {
        tier: 5,
        basic: [
          part('gas', { fluid: true }),
          part('box', {
            packager: true,
            why: 'packaged',
            other: {
              recipe: 'Box',
              machine: 'Assembler',
              alt: false,
              packager: false,
              scored: true,
            },
          }),
          part('can', { packager: true }),
        ],
        alts: [],
      },
    ],
  };
  const ids = (ps: BatchPart[]) => ps.map((p) => `${p.item}:${p.machine}`);

  it('takes ticked parts from every tier, leaving out what the options keep out', () => {
    expect(ids(chooseParts(picks, {}))).toEqual(['a:Constructor', 'box:Assembler']);
    expect(ids(chooseParts(picks, { items: ['box', 'ore'] }))).toEqual(['box:Assembler']);
    expect(chooseParts(picks, {}).find((p) => p.item === 'box')?.why).toBeUndefined();
  });

  it('lets in fluids, intermediates, Packager recipes and alternates when asked', () => {
    expect(ids(chooseParts(picks, { fluids: true, intermediates: true, packager: true }))).toEqual([
      'a:Constructor',
      'ore:Constructor',
      'gas:Constructor',
      'box:Constructor',
      'can:Constructor',
    ]);
    expect(chooseParts(picks, { alts: true }).map((p) => p.alt)).toEqual([true]);
  });
});
