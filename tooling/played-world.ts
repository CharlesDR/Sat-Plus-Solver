/**
 * Charles's own save (AR-5, A113): `fixtures/worlds/played-world.json`, as
 * exported on 2026-11-03. The other fixtures are samples; this one has the
 * settings, links and factory sizes the planner is really used with.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Model } from '@sps/data';
import type { Solver } from '@sps/solver';
import { migrateWorld, resolveWorld, switchModVersion, type Factory, type World } from '@sps/world';
import { ROOT } from './build-data';

const FILE = join(ROOT, 'fixtures', 'worlds', 'played-world.json');

/** The save as the app opens it: migrated, on the mod version it names. */
export function playedWorld(): World {
  return migrateWorld(JSON.parse(readFileSync(FILE, 'utf8')));
}

export function factoryNamed(world: World, name: string): Factory {
  const f = world.factories.find((x) => x.name === name);
  if (!f) throw new Error(`The played world has no factory "${name}".`);
  return f;
}

/** The save switched to `version` as the SF+ chip does it (A111). */
export function playedWorldOn(version: string, model: Model): World {
  return switchModVersion(playedWorld(), version, model).world;
}

/** Every error a solve of `world` reports, as `<factory or world>: <message>`; empty when it solves. */
export async function solveErrors(world: World, solver: Solver): Promise<string[]> {
  const r = await resolveWorld(world, solver.model, (request) => solver.solve(request));
  const errors = (list: readonly { severity: string; message: string }[], where: string) =>
    list.filter((d) => d.severity === 'error').map((d) => `${where}: ${d.message}`);
  return [
    ...errors(r.diagnostics, 'world'),
    ...r.factories.flatMap((f) => errors(f.result.diagnostics, f.name)),
  ];
}
