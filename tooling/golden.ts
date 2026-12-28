/**
 * Golden harness (docs/ARCHITECTURE.md §T10): each `fixtures/golden/*.json`
 * holds a request and the plan satisfactory-tools gives for it (on the
 * vanilla-mini model), or for `sfplus` cases the full SF+ model's plan as
 * verified in game. A `newWorld` case (DQ-4) names only its targets: the app's
 * own defaults make its request, so a changed default or cap moves its plan.
 * Machine counts, imports, surplus, objective and power must match within
 * 1e-6 relative.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Model } from '@sps/data';
import type { ItemRate, SolveRequest, SolveResult } from '@sps/solver';
import { createWorld, factorySolveRequest, type WorldDefaults } from '@sps/world';
import { PINNED_VERSION, ROOT } from './build-data';

export interface GoldenCase {
  name: string;
  description: string;
  model: 'vanilla-mini' | 'sfplus';
  /** The SF+ mod version of an `sfplus` case (A111); missing = PINNED_VERSION. */
  modVersion?: string;
  /** As SolveRequest, except an import `cap` of null means unlimited (JSON has no Infinity). */
  request?: SolveRequest;
  /** Instead of `request`: one factory in a new world, with these settings changed. */
  newWorld?: { targets: ItemRate[]; defaults?: Partial<WorldDefaults> };
  expected: {
    status: SolveResult['status'];
    recipes: Record<string, number>;
    imports: Record<string, number>;
    surplus: Record<string, number>;
    objectiveValue?: number;
    power?: SolveResult['power'];
  };
}

const GOLDEN_DIR = join(ROOT, 'fixtures', 'golden');
const REL_TOL = 1e-6;

export function loadVanillaMini(): Model {
  return JSON.parse(readFileSync(join(ROOT, 'fixtures', 'vanilla-mini', 'model.json'), 'utf8'));
}

export function loadGoldenCases(dir = GOLDEN_DIR): GoldenCase[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as GoldenCase);
}

export const goldenVersion = (c: GoldenCase): string => c.modVersion ?? PINNED_VERSION;

/** The request `c` solves on `model`: its own, or the one the app builds for its new world. */
export function goldenRequest(c: GoldenCase, model: Model): SolveRequest {
  if (c.newWorld) {
    const world = createWorld();
    const factory = world.factories[0]!;
    factory.request.targets = c.newWorld.targets;
    world.defaults = { ...world.defaults, ...c.newWorld.defaults };
    return factorySolveRequest(world, model, factory.id);
  }
  if (!c.request) throw new Error(`Golden case ${c.name} has neither a request nor a newWorld.`);
  const imports = c.request.imports?.map((i) => ({ ...i, cap: i.cap ?? Infinity }));
  return { ...c.request, ...(imports ? { imports } : {}) };
}

const close = (a: number, b: number) =>
  Math.abs(a - b) <= REL_TOL * Math.max(Math.abs(a), Math.abs(b), 1e-12);

/** Lists every difference between a result and the golden expectation; empty when it matches. */
export function compareGolden(c: GoldenCase, r: SolveResult): string[] {
  const diffs: string[] = [];
  if (r.status !== c.expected.status) diffs.push(`status ${r.status} ≠ ${c.expected.status}`);
  const map = (label: string, actual: Record<string, number>, expected: Record<string, number>) => {
    for (const k of [...new Set([...Object.keys(actual), ...Object.keys(expected)])].sort()) {
      const a = actual[k] ?? 0;
      const e = expected[k] ?? 0;
      if (!close(a, e)) diffs.push(`${label} ${k}: got ${a}, expected ${e}`);
    }
  };
  map('recipe', Object.fromEntries(r.recipes.map((x) => [x.id, x.machines])), c.expected.recipes);
  map('import', Object.fromEntries(r.imports.map((x) => [x.item, x.rate])), c.expected.imports);
  map('surplus', Object.fromEntries(r.surplus.map((x) => [x.item, x.rate])), c.expected.surplus);
  if (
    c.expected.objectiveValue !== undefined &&
    !close(r.objectiveValue ?? NaN, c.expected.objectiveValue)
  )
    diffs.push(`objective: got ${r.objectiveValue}, expected ${c.expected.objectiveValue}`);
  if (c.expected.power) map('power', { ...r.power }, { ...c.expected.power });
  return diffs;
}
