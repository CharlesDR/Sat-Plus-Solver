import { describe, expect, test } from 'vitest';
import { createHighsBackend } from './highs';
import { toLpArrays } from './lpFormat';
import type { LpModel } from './types';

const backend = createHighsBackend();

describe('toLpArrays', () => {
  test('orders columns as the LP reader did, merges terms and splits ranged rows', () => {
    const a = toLpArrays({
      sense: 'min',
      objective: [{ var: 'b', coef: 1 }],
      variables: [{ name: 'a', hi: 4 }, { name: 'b' }, { name: 'c', lo: -Infinity, integer: true }],
      constraints: [
        {
          name: 'r',
          terms: [
            { var: 'c', coef: 2 },
            { var: 'a', coef: 1 },
          ],
          lo: 1,
          hi: 3,
        },
        {
          name: 'eq',
          terms: [
            { var: 'a', coef: 1 },
            { var: 'a', coef: -1 },
          ],
          lo: 0,
          hi: 0,
        },
      ],
    });
    // b from the objective, then c and a from row r; the empty row writes `0 a`.
    expect(a.columns).toEqual(['b', 'c', 'a']);
    expect(a.rows).toEqual(['r', 'r', 'eq']);
    expect([...a.rowLower]).toEqual([1, -Infinity, 0]);
    expect([...a.rowUpper]).toEqual([Infinity, 3, 0]);
    expect([...a.starts]).toEqual([0, 2, 4, 4]);
    expect([...a.indices]).toEqual([1, 2, 1, 2]);
    expect([...a.colCost]).toEqual([1, 0, 0]);
    expect([...a.colLower]).toEqual([0, -Infinity, 0]);
    expect([...a.colUpper]).toEqual([Infinity, Infinity, 4]);
    expect([...a.integrality]).toEqual([0, 1, 0]);
  });

  test('sums duplicate terms and keeps an integer free column', () => {
    const a = toLpArrays({
      sense: 'max',
      objective: [
        { var: 'x', coef: 2 },
        { var: 'x', coef: 1 },
        { var: 'y', coef: 0 },
      ],
      variables: [
        { name: 'x', hi: 4 },
        { name: 'y', lo: -Infinity, integer: true },
      ],
      constraints: [{ name: 'eq', terms: [{ var: 'y', coef: 1 }], lo: 2, hi: 2 }],
    });
    expect(a.sense).toBe('max');
    expect(a.columns).toEqual(['x', 'y']);
    expect([...a.colCost]).toEqual([3, 0]);
    expect([...a.colLower]).toEqual([0, -Infinity]);
    expect([...a.integrality]).toEqual([0, 1]);
    expect([...a.rowLower]).toEqual([2]);
    expect([...a.indices]).toEqual([1]);
    expect([...a.values]).toEqual([1]);
  });

  test('rejects unknown variables, non-finite coefficients and duplicates', () => {
    const base: LpModel = {
      sense: 'min',
      objective: [],
      variables: [{ name: 'x' }],
      constraints: [],
    };
    expect(() => toLpArrays({ ...base, objective: [{ var: 'nope', coef: 1 }] })).toThrow(
      /Unknown LP variable/,
    );
    expect(() => toLpArrays({ ...base, objective: [{ var: 'x', coef: NaN }] })).toThrow(
      /Non-finite/,
    );
    expect(() => toLpArrays({ ...base, variables: [{ name: 'x' }, { name: 'x' }] })).toThrow(
      /Duplicate/,
    );
  });
});

describe('HiGHS backend', () => {
  test('solves an LP and returns values by model name', async () => {
    // max 3a + 2b  s.t. a + b <= 4, a + 3b <= 6, a <= 3
    const sol = await backend.solve({
      sense: 'max',
      objective: [
        { var: 'a', coef: 3 },
        { var: 'b', coef: 2 },
      ],
      variables: [{ name: 'a', hi: 3 }, { name: 'b' }],
      constraints: [
        {
          name: 'cap',
          terms: [
            { var: 'a', coef: 1 },
            { var: 'b', coef: 1 },
          ],
          hi: 4,
        },
        {
          name: 'mix',
          terms: [
            { var: 'a', coef: 1 },
            { var: 'b', coef: 3 },
          ],
          hi: 6,
        },
      ],
    });
    expect(sol.status).toBe('optimal');
    expect(sol.objective).toBeCloseTo(11, 9);
    expect(sol.values!.get('a')).toBeCloseTo(3, 9);
    expect(sol.values!.get('b')).toBeCloseTo(1, 9);
    expect(sol.duals!.has('cap')).toBe(true);
  });

  test('solves a MILP', async () => {
    const sol = await backend.solve({
      sense: 'max',
      objective: [{ var: 'n', coef: 1 }],
      variables: [{ name: 'n', integer: true }],
      constraints: [{ name: 'cap', terms: [{ var: 'n', coef: 2 }], hi: 7 }],
    });
    expect(sol.status).toBe('optimal');
    expect(sol.values!.get('n')).toBe(3);
    expect(sol.gap).toBe(0);
  });

  test('reports MILP infeasibility and maps names back', async () => {
    const infeasible = await backend.solve({
      sense: 'min',
      objective: [{ var: 'n', coef: 1 }],
      variables: [{ name: 'n', integer: true, hi: 1 }],
      constraints: [{ name: 'low', terms: [{ var: 'n', coef: 1 }], lo: 1.5 }],
    });
    expect(infeasible.status).toBe('infeasible');
    const sol = await backend.solve({
      sense: 'min',
      objective: [
        { var: 'whole', coef: 1 },
        { var: 'frac', coef: 1 },
      ],
      variables: [{ name: 'whole', integer: true }, { name: 'frac' }],
      constraints: [
        {
          name: 'link',
          terms: [
            { var: 'frac', coef: 1 },
            { var: 'whole', coef: -1 },
          ],
          hi: 0,
        },
        { name: 'need', terms: [{ var: 'frac', coef: 1 }], lo: 1.25 },
      ],
    });
    expect(sol.status).toBe('optimal');
    expect(sol.values!.get('whole')).toBeCloseTo(2, 9);
    expect(sol.values!.get('frac')).toBeCloseTo(1.25, 9);
  });

  test('reports infeasible and unbounded models', async () => {
    const infeasible = await backend.solve({
      sense: 'min',
      objective: [{ var: 'x', coef: 1 }],
      variables: [{ name: 'x', hi: 1 }],
      constraints: [{ name: 'need', terms: [{ var: 'x', coef: 1 }], lo: 2 }],
    });
    expect(['infeasible', 'infeasible-or-unbounded']).toContain(infeasible.status);
    expect(infeasible.values).toBeUndefined();

    const unbounded = await backend.solve({
      sense: 'max',
      objective: [{ var: 'x', coef: 1 }],
      variables: [{ name: 'x' }],
      constraints: [{ name: 'floor', terms: [{ var: 'x', coef: 1 }], lo: 1 }],
    });
    expect(['unbounded', 'infeasible-or-unbounded']).toContain(unbounded.status);
  });

  test('does not call a bounded LP unbounded (BF-6)', async () => {
    // Cut down from a 2026.4.842 plan with eight uncapped imports. Every cost
    // and every variable is ≥ 0, so the minimum is bounded, yet HiGHS's
    // presolve reported it unbounded. Each row: item, demand, then terms.
    const rows = `
      caterium-ingot   0   240 cast-caterium-ingot, 40 caterium-ingot, 600 mine-caterium, -15 soft-magnetic-core, -1 surplus
      crushed-aurovite 0   60 crushed-aurovite, -120 crushed-caterium, -180 crushed-copper-aurovite, 600 mine-crushed
      crushed-gangue   0   -37.5 cast-steel-ingot, 22.5 crushed-aurovite, 30 crushed-caterium, 16 crushed-copper-aurovite, -30 flue-gas-filtrator, 200 mine-crushed, -11.25 slag-concrete
      crushed-iron     0   -120 molten-iron, 40 tailings-slurry-filtrator
      flue-gas         0   30 cast-steel-ingot, -50 flue-gas-filtrator, 20 molten-steel
      magnitar-billet  0   135 cast-magnitar-billet, -22.5 soft-magnetic-core
      molten-caterium  0   -80 cast-caterium-ingot, 80 molten-caterium
      molten-iron      0   60 molten-iron, -40 molten-magnitar, -40 molten-steel
      molten-magnitar  0   -45 cast-magnitar-billet, 60 molten-magnitar
      nitrogen-gas     210 60 nitrogen-gas-sulfur
      sulfur           0   -120 callanite-ore-sulfur, 18 flue-gas-filtrator, -120 nitrogen-gas-sulfur
      tailings-slurry  0   100 mine-caterium, 5 molten-caterium, 20 molten-magnitar, -40 tailings-slurry-filtrator`
      .trim()
      .split('\n')
      .map((line) => {
        const [name, rhs, ...rest] = line.trim().split(/\s+/);
        const terms = rest
          .join(' ')
          .split(', ')
          .map((t) => {
            const [coef, v] = t.split(' ');
            return { var: v!, coef: Number(coef) };
          });
        return { name: name!, terms, lo: Number(rhs), hi: Number(rhs) };
      });
    // The variables in the order the plan's LP had them.
    const recipes = [...new Set(rows.flatMap((r) => r.terms.map((t) => t.var)))]
      .filter((v) => v !== 'surplus')
      .sort();
    const sol = await backend.solve({
      sense: 'min',
      objective: [
        ...recipes.map((r) => ({ var: r, coef: 1e-9 })),
        { var: 'mine-caterium', coef: 0.011913868077749253 },
        { var: 'mine-crushed', coef: 0.011913868077749253 },
      ],
      variables: [...recipes, 'surplus'].map((name) => ({ name })),
      constraints: rows,
    });
    expect(sol.status).toBe('optimal');
    expect(sol.values!.get('nitrogen-gas-sulfur')).toBeCloseTo(3.5, 9);
  });

  test('handles a model with nothing to optimize', async () => {
    const sol = await backend.solve({
      sense: 'min',
      objective: [],
      variables: [],
      constraints: [],
    });
    expect(sol.status).toBe('optimal');
  });
});
