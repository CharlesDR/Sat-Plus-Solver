import type { Model } from '@sps/data';
import { createHighsBackend, createSolver } from '@sps/solver';
import { beforeAll, describe, expect, test } from 'vitest';
import { modVersions, readInputs, runPipeline } from './build-data';
import { playedWorld, playedWorldOn, solveErrors } from './played-world';

const backend = createHighsBackend();

// Errors only: a plan may change with the data, but the world people play must still solve.
describe.each(modVersions())('%s: the played world (AR-5)', (version) => {
  let model: Model;

  beforeAll(async () => {
    model = (await runPipeline(readInputs(version))).result.model!;
  }, 120_000);

  test('every factory solves with no error', async () => {
    const world = playedWorldOn(version, model);
    expect(world.meta.modVersion).toBe(version);
    expect(world.factories.length).toBeGreaterThan(0);
    expect(await solveErrors(world, createSolver(model, backend))).toEqual([]);
  }, 60_000);

  test('a part that loses its recipes is reported', async () => {
    const part = 'smooth-belt-drive';
    const without: Model = {
      ...model,
      recipes: model.recipes.filter((r) => !r.outputs.some((o) => o.item === part)),
    };
    const errors = await solveErrors(playedWorld(), createSolver(without, backend));
    expect(errors.join('\n')).toContain('Nothing can produce Smooth Belt Drive');
  }, 60_000);
});
