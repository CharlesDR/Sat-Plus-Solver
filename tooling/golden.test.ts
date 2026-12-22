import type { Model } from '@sps/data';
import { createHighsBackend, solve } from '@sps/solver';
import { beforeAll, describe, expect, test } from 'vitest';
import { readInputs, runPipeline } from './build-data';
import {
  compareGolden,
  goldenRequest,
  goldenVersion,
  loadGoldenCases,
  loadVanillaMini,
  type GoldenCase,
} from './golden';

const backend = createHighsBackend();
const model = loadVanillaMini();
const cases = loadGoldenCases();
/** The SF+ models the cases name, by mod version. */
const sfplus = new Map<string, Model>();
const modelOf = (c: GoldenCase) => (c.model === 'sfplus' ? sfplus.get(goldenVersion(c))! : model);

beforeAll(async () => {
  for (const c of cases) {
    const version = goldenVersion(c);
    if (c.model === 'sfplus' && !sfplus.has(version))
      sfplus.set(version, (await runPipeline(readInputs(version))).result.model!);
  }
}, 120_000);

describe('golden cases', () => {
  test('there are at least 5 cases', () => {
    expect(cases.length).toBeGreaterThanOrEqual(5);
  });

  test.each(cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const result = await solve(modelOf(c), goldenRequest(c, modelOf(c)), backend);
    expect(compareGolden(c, result)).toEqual([]);
  });

  test('the harness reports a mismatch', async () => {
    const c = cases.find((x) => x.name === 'iron-plate-60')!;
    const result = await solve(model, goldenRequest(c, model), backend);
    const wrong = {
      ...c,
      expected: { ...c.expected, recipes: { ...c.expected.recipes, 'iron-plate': 3.0001 } },
    };
    expect(compareGolden(wrong, result)).toEqual(['recipe iron-plate: got 3, expected 3.0001']);
  });
});
