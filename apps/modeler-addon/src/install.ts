/**
 * The last step of the public release's install.cmd, run on the bundled node.exe once the add-on's
 * files are in the Modeler folder: points Modeler's launcher at the add-on and builds each SF+
 * version's game_data.json from the user's own Modeler file and the shipped patches.
 *
 * Usage: node install.mjs <Modeler folder>
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPatch, gameDataText, type GameData, type GameDataPatch } from './game-data-patch';

/** The launcher config with Modeler's own jar swapped for the add-on's. */
export const pointAtAddon = (cfg: string) =>
  cfg.replace(/^(app\.mainjar=.*[\\/])satisfactory_modeler\.jar(?=\r?$)/m, '$1optimal-solver.jar');

export function install(modeler: string, patches: string): string[] {
  const notes: string[] = [];
  const cfg = join(modeler, 'app', 'satisfactory_modeler.cfg');
  const data = join(modeler, 'game_data');
  if (
    !existsSync(cfg) ||
    !existsSync(join(modeler, 'modeler.jar')) ||
    !existsSync(join(data, 'game_data.json'))
  ) {
    throw new Error(
      `${modeler} is not a Satisfactory Modeler folder (no app\\satisfactory_modeler.cfg, modeler.jar or game_data\\game_data.json).`,
    );
  }

  // Keep Modeler's config as .original (switching the add-on off is copying it back).
  const original = `${cfg}.original`;
  if (!existsSync(original)) copyFileSync(cfg, original);
  const text = readFileSync(original, 'utf8');
  const next = pointAtAddon(text);
  if (next === text)
    throw new Error(`No app.mainjar line for satisfactory_modeler.jar in ${original}.`);
  writeFileSync(cfg, next);

  // Modeler's own recipes: the add-on keeps them as game_data.original.json once it has run.
  const baseFile = existsSync(join(data, 'game_data.original.json'))
    ? join(data, 'game_data.original.json')
    : join(data, 'game_data.json');
  const bytes = readFileSync(baseFile);
  const hash = createHash('sha256').update(bytes).digest('hex');
  const base = JSON.parse(bytes.toString('utf8')) as GameData;
  let warned = false;
  for (const f of readdirSync(patches)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    const patch = JSON.parse(readFileSync(join(patches, f), 'utf8')) as GameDataPatch;
    if (patch.base !== hash && !warned) {
      notes.push(
        'Your Modeler recipe file is not the one BagelSolve was made for (Modeler 1.8.0). The SF+ versions were built from it anyway; recipes BagelSolve does not change stay as in your file.',
      );
      warned = true;
    }
    const version = f.slice(0, -'.json'.length);
    mkdirSync(join(data, 'versions', version), { recursive: true });
    writeFileSync(
      join(data, 'versions', version, 'game_data.json'),
      gameDataText(applyPatch(base, patch)),
    );
  }
  return notes;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const modeler = process.argv[2];
  try {
    if (!modeler) throw new Error('usage: node install.mjs <Modeler folder>');
    for (const n of install(modeler, join(dirname(fileURLToPath(import.meta.url)), 'game-data')))
      console.log(n);
    console.log('BagelSolve is installed. Start Modeler as usual.');
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
