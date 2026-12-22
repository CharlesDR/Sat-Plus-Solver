/**
 * The parts each mod version can make (AR-12), as `fixtures/parts/<version>.json`.
 * The every-part tests solve what a version lists, so a part that lost its last
 * recipe used to drop out of them unseen. When this fails:
 * - a part is missing: find out why. If the version really lost it, take it off
 *   the list in a commit of its own, with Charles's OK, as for a golden fixture.
 * - a part is new: add it, so losing it later is noticed.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Model } from '@sps/data';
import { describe, expect, test } from 'vitest';
import { partTargets } from './all-parts';
import { modVersions, readInputs, ROOT, runPipeline } from './build-data';

const DIR = join(ROOT, 'fixtures', 'parts');

function partChanges(model: Model, listed: readonly string[]) {
  const made = partTargets(model);
  return {
    missing: listed.filter((p) => !made.includes(p)),
    added: made.filter((p) => !listed.includes(p)),
  };
}

test('every mod version has a parts list, and no list outlives its version', () => {
  expect(existsSync(DIR) ? readdirSync(DIR).sort() : []).toEqual(
    modVersions()
      .map((v) => `${v}.json`)
      .sort(),
  );
});

describe.each(modVersions())('%s: parts it can make (AR-12)', (version) => {
  const listed = JSON.parse(readFileSync(join(DIR, `${version}.json`), 'utf8')) as string[];

  test('match the list', async () => {
    const model = (await runPipeline(readInputs(version))).result.model!;
    expect(partChanges(model, listed)).toEqual({ missing: [], added: [] });

    // A part whose last recipe goes is reported.
    const part = 'smooth-belt-drive';
    const recipes = model.recipes.filter((r) => !r.outputs.some((o) => o.item === part));
    expect(partChanges({ ...model, recipes }, listed)).toEqual({ missing: [part], added: [] });
  }, 60_000);
});
