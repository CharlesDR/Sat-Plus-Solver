import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Model } from '@sps/data';
import {
  createHighsBackend,
  type CostCacheEntry,
  type Solver,
  type SolveResult,
} from '@sps/solver';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_SOLVES, openCache } from './cache';
import { bundledProfiles, costSolver, DEFAULT_PARAMS, PROFILES, settingsRequest } from './plan';

const dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), 'bagelsolve-cache-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A solver that counts its solves and answers with an unbounded rate in it. */
const counting = () => {
  let calls = 0;
  const solver = {
    solve: async (request: { targets: { rate: number }[] }) => {
      calls++;
      return {
        status: 'ok',
        diagnostics: [],
        rate: request.targets[0]!.rate,
        cap: Infinity,
      } as unknown as SolveResult;
    },
  } as unknown as Solver;
  return { solver, calls: () => calls };
};

describe('driver cache', () => {
  it('answers a repeated solve from disk, the same result, also in the next run', async () => {
    const dir = temp();
    const a = counting();
    const first = openCache(dir, 'build-a').remember(a.solver, '{"model":1}');
    const request = { targets: [{ item: 'x', rate: 2 }] };
    const r1 = await first.solve(request);
    // A new run (a new cache object) on the same build and model.
    const b = counting();
    const r2 = await openCache(dir, 'build-a').remember(b.solver, '{"model":1}').solve(request);
    expect(r2).toEqual(r1);
    expect((r2 as unknown as { cap: number }).cap).toBe(Infinity);
    expect(b.calls()).toBe(0);
    // Another Outpost's model or another request solves again.
    await openCache(dir, 'build-a').remember(b.solver, '{"model":2}').solve(request);
    await openCache(dir, 'build-a')
      .remember(b.solver, '{"model":1}')
      .solve({ targets: [{ item: 'x', rate: 3 }] });
    expect(b.calls()).toBe(2);
  });

  it('starts afresh for a new build and removes what the old one left', async () => {
    const dir = temp();
    const old = openCache(dir, 'build-a');
    await old.remember(counting().solver, 'm').solve({ targets: [{ item: 'x', rate: 1 }] });
    old.saveCosts('data', [['k', { item: 'water', rate: 60, cost: {}, resourceTypes: [] }]]);
    const fresh = openCache(dir, 'build-b');
    expect(fresh.costs('data')).toEqual([]);
    expect(readdirSync(join(dir, 'solves'))).toEqual([]);
    const c = counting();
    await fresh.remember(c.solver, 'm').solve({ targets: [{ item: 'x', rate: 1 }] });
    expect(c.calls()).toBe(1);
  });

  it('keeps costs per model data, and only the newest solves', async () => {
    const dir = temp();
    const cache = openCache(dir, 'b');
    const entry: CostCacheEntry = [
      'k',
      { item: 'water', rate: 60, cost: { power: 1 }, resourceTypes: [] },
    ];
    cache.saveCosts('d1', [entry]);
    expect(openCache(dir, 'b').costs('d1')).toEqual([entry]);
    expect(openCache(dir, 'b').costs('d2')).toEqual([]);
    const solver = cache.remember(counting().solver, 'm');
    for (let i = 0; i <= MAX_SOLVES; i++) await solver.solve({ targets: [{ item: 'x', rate: i }] });
    expect(readdirSync(join(dir, 'solves')).length).toBe(MAX_SOLVES);
  });

  it('runs uncached where it cannot write', async () => {
    const dir = temp();
    const file = join(dir, 'not-a-folder');
    writeFileSync(file, '');
    const cache = openCache(file, 'b');
    const c = counting();
    const solver = cache.remember(c.solver, 'm');
    await solver.solve({ targets: [{ item: 'x', rate: 1 }] });
    await solver.solve({ targets: [{ item: 'x', rate: 1 }] });
    expect(c.calls()).toBe(2);
    cache.saveCosts('d', []);
    expect(cache.costs('d')).toEqual([]);
  });
});

describe('bundled miner fluid costs', () => {
  const model = JSON.parse(
    readFileSync(
      join(import.meta.dirname, '..', '..', '..', 'data', 'generated', '2026.4.858', 'model.json'),
      'utf8',
    ),
  ) as Model;
  const backend = createHighsBackend();

  it('cover every plan the window offers at the defaults, with alternates off and all', () => {
    const names = bundledProfiles().map((b) => `${b.profile.name}/${b.params.alternates}`);
    for (const p of PROFILES) expect(names.some((n) => n.startsWith(`${p.name}/`))).toBe(true);
  });

  it('are what a plan on any Outpost looks up: the same settings give the same keys', async () => {
    const profile = PROFILES[0]!;
    const table = costSolver(model, backend);
    const costs = await table.supplyCosts(
      settingsRequest(model, '2026.4.858', DEFAULT_PARAMS, profile),
    );
    expect(costs.length).toBeGreaterThan(0);
    // An Outpost adds items and pseudo recipes of its own; the settings request doesn't change.
    const outpost: Model = {
      ...model,
      recipes: [
        ...model.recipes,
        { ...model.recipes[0]!, id: 'oa:m1', heater: undefined },
      ] as Model['recipes'],
    };
    const seeded = costSolver(model, backend);
    seeded.seedCosts(table.costEntries());
    const before = seeded.costEntries().length;
    const again = await seeded.supplyCosts(
      settingsRequest(outpost, '2026.4.858', DEFAULT_PARAMS, profile),
    );
    expect(again).toEqual(costs);
    expect(seeded.costEntries().length).toBe(before);
  });
});
