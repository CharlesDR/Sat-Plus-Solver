import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { correctGameData } from '../../../packages/data/src/corrections';
import { Issues } from '../../../packages/data/src/issues';
import { CorrectionsConfig, stripComments, type RawGameData } from '../../../packages/data/src/raw';
import { applyPatch, gameDataText, makePatch, type GameData } from './game-data-patch';
import { install, pointAtAddon } from './install';

const root = join(import.meta.dirname, '..', '..', '..');
const versions = join(root, 'mod-versions');
// Satisfactory Modeler 1.8.0 ships this file byte for byte.
const modelerFile = readFileSync(join(versions, '2026.3.489', 'game_data.json'));
const modeler = JSON.parse(modelerFile.toString('utf8')) as GameData;
const hash = createHash('sha256').update(modelerFile).digest('hex');
/** What tools/game-data.ts writes for a version. */
const corrected = (v: string) =>
  correctGameData(
    JSON.parse(readFileSync(join(versions, v, 'game_data.json'), 'utf8')) as RawGameData,
    CorrectionsConfig.parse(
      stripComments(JSON.parse(readFileSync(join(versions, v, 'corrections.json'), 'utf8'))),
    ),
    new Issues(),
  ) as unknown as GameData;
const shipped = ['2026.4.651', '2026.4.842', '2026.4.858'];

describe('game data patches', () => {
  it.each(shipped)('rebuild %s from Modeler’s own file, byte for byte', (v) => {
    const target = corrected(v);
    const patch = makePatch(modeler, target, hash);
    expect(gameDataText(applyPatch(modeler, patch))).toBe(gameDataText(target));
    // The patch holds only what differs, a small share of Modeler's file.
    expect(JSON.stringify(patch).length).toBeLessThan(modelerFile.length / 4);
  });

  it('adds, replaces and drops by name, keeping the order', () => {
    const e = (Name: string, x = 0) => ({ Name, x });
    const base = { L: [e('a'), e('b'), e('c')] };
    const target = { L: [e('n'), e('a', 1), e('m'), e('c')] };
    const patch = makePatch(base, target, '');
    expect(patch.lists.L).toEqual({
      set: { a: e('a', 1) },
      add: [
        [null, e('n')],
        ['a', e('m')],
      ],
      drop: ['b'],
    });
    expect(applyPatch(base, patch)).toEqual(target);
  });
});

describe('install', () => {
  const cfg =
    '[Application]\r\napp.mainjar=$APPDIR\\satisfactory_modeler.jar\r\n\n[JavaOptions]\r\njava-options=-Djpackage.app-version=1.0\r\n';

  it('points only the mainjar line at the add-on', () => {
    expect(pointAtAddon(cfg)).toBe(cfg.replace('satisfactory_modeler.jar', 'optimal-solver.jar'));
  });

  it('writes each version and keeps Modeler’s config', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bagelsolve-'));
    const patches = join(dir, 'patches');
    mkdirSync(join(dir, 'app'));
    mkdirSync(join(dir, 'game_data'));
    mkdirSync(patches);
    writeFileSync(join(dir, 'modeler.jar'), '');
    writeFileSync(join(dir, 'app', 'satisfactory_modeler.cfg'), cfg);
    writeFileSync(join(dir, 'game_data', 'game_data.json'), modelerFile);
    writeFileSync(
      join(patches, '2026.4.858.json'),
      JSON.stringify(makePatch(modeler, corrected('2026.4.858'), hash)),
    );
    expect(install(dir, patches)).toEqual([]);
    expect(readFileSync(join(dir, 'app', 'satisfactory_modeler.cfg.original'), 'utf8')).toBe(cfg);
    expect(readFileSync(join(dir, 'app', 'satisfactory_modeler.cfg'), 'utf8')).toContain(
      'optimal-solver.jar\r\n',
    );
    expect(
      readFileSync(join(dir, 'game_data', 'versions', '2026.4.858', 'game_data.json'), 'utf8'),
    ).toBe(gameDataText(corrected('2026.4.858')));
    // Run again (an update): same result, Modeler's config still kept as it was.
    expect(install(dir, patches)).toEqual([]);
    expect(readFileSync(join(dir, 'app', 'satisfactory_modeler.cfg.original'), 'utf8')).toBe(cfg);
  });
});
