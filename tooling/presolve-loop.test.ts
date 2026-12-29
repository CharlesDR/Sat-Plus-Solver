import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Model } from '@sps/data';
import { createHighsBackend, solve, type SolveRequest } from '@sps/solver';
import { expect, test } from 'vitest';

const root = join(import.meta.dirname, '..');
const read = <T>(path: string) => JSON.parse(readFileSync(join(root, path), 'utf8')) as T;

// BF-8: with HiGHS's parallel rows and columns presolve rule on, one of this
// request's MILPs never returned, past its time limit. The request is the web
// app's own for 1/min Packaged Chlorine Gas, alternates on, up to T8.
test('a MILP that looped in HiGHS presolve solves', async () => {
  const model = read<Model>('data/generated/2026.4.842/model.json');
  const request = read<SolveRequest>('fixtures/regression/bf8-packaged-chlorine-request.json');
  const result = await solve(model, request, createHighsBackend());
  expect(result.status).toBe('ok');
}, 30_000);
