/**
 * Writes Modeler's game_data.json for each SF+ mod version: the version's
 * dataset with its corrections.json applied, exactly as Sat-Plus-Solver's data
 * build applies them (correctGameData, A114). Names stay the dataset's, so
 * existing Modeler saves keep loading. Every other field is kept as it is.
 * Modeler reads only a file named exactly game_data.json, so each version gets
 * its own folder: dist/game_data/versions/<version>/game_data.json, which is
 * game_data\\versions in a Modeler folder. Each version's file also goes out as a patch on the
 * file Modeler 1.8.0 ships (mod-versions/2026.3.489), in dist/app/optimal-solve/game-data/, for
 * the public release, which must not hold Modeler's file (src/game-data-patch.ts).
 *
 * Usage (from apps/modeler-addon): pnpm game-data <version>...
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { correctGameData } from '../../../packages/data/src/corrections';
import { Issues } from '../../../packages/data/src/issues';
import { CorrectionsConfig, stripComments } from '../../../packages/data/src/raw';
import { gameDataText, makePatch, type GameData } from '../src/game-data-patch';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const outDir = join(here, '..', 'dist', 'game_data', 'versions');
const patchDir = join(here, '..', 'dist', 'app', 'optimal-solve', 'game-data');
const modelerFile = readFileSync(join(repo, 'mod-versions', '2026.3.489', 'game_data.json'));
const modelerData = JSON.parse(modelerFile.toString('utf8')) as GameData;
const modelerHash = createHash('sha256').update(modelerFile).digest('hex');
const versions = process.argv.slice(2);
if (!versions.length) throw new Error('usage: pnpm game-data <version>...');

for (const version of versions) {
  const dir = join(repo, 'mod-versions', version);
  const data = JSON.parse(readFileSync(join(dir, 'game_data.json'), 'utf8'));
  let text = '{}';
  try {
    text = readFileSync(join(dir, 'corrections.json'), 'utf8');
  } catch {
    // no corrections for this version
  }
  const corrections = CorrectionsConfig.parse(stripComments(JSON.parse(text)));
  const issues = new Issues();
  // The raw objects go in as they are, so fields the schema doesn't list survive.
  const corrected = correctGameData(data, corrections, issues);
  const errors = issues.list.filter((i: { severity: string }) => i.severity === 'error');
  if (errors.length) throw new Error(`${version}: ${JSON.stringify(errors, null, 1)}`);
  mkdirSync(join(outDir, version), { recursive: true });
  writeFileSync(join(outDir, version, 'game_data.json'), gameDataText(corrected));
  mkdirSync(patchDir, { recursive: true });
  writeFileSync(
    join(patchDir, `${version}.json`),
    JSON.stringify(makePatch(modelerData, corrected as unknown as GameData, modelerHash)),
  );
  const changed = (a: unknown[], b: unknown[]) =>
    a.filter((x, i) => JSON.stringify(x) !== JSON.stringify(b[i])).length;
  console.log(
    `${version}: ${changed(corrected.Recipes, data.Recipes)} recipes, ${changed(corrected.Parts, data.Parts)} parts, ${changed(corrected.Machines, data.Machines)} machines corrected`,
  );
}
