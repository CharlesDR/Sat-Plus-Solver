/**
 * What the driver keeps between runs, in a folder beside it. Each click runs
 * the driver afresh, so without this every run would cost the miner fluids
 * again and Apply would solve its plan again.
 *
 * - Costs: the cost solver's entries (`Solver.costEntries`), per model data.
 * - Solves: each plan solve's result, by a hash of the build, the Outpost's
 *   model and the request. The solver is deterministic, so a saved result is
 *   the one it would give again.
 *
 * Everything is keyed by the driver build too, so a new build starts afresh
 * and removes what older builds left. Without a writable folder it runs
 * uncached, as before.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CostCacheEntry, Solver, SolveRequest, SolveResult } from '@sps/solver';

/** Costs kept per model data, newest last (as the web app keeps them, A90). */
export const MAX_COSTS = 2000;
/** Solve results kept, newest by time. */
export const MAX_SOLVES = 200;

/** JSON with ±Infinity kept, since result rates and caps may be unbounded. */
const INF = '__inf__';
const replacer = (_: string, v: unknown) =>
  v === Infinity ? INF : v === -Infinity ? `-${INF}` : v;
const reviver = (_: string, v: unknown) => (v === INF ? Infinity : v === `-${INF}` ? -Infinity : v);
export const toJson = (v: unknown) => JSON.stringify(v, replacer);
export const fromJson = <T>(text: string) => JSON.parse(text, reviver) as T;

const hash = (...parts: string[]) => {
  const h = createHash('sha256');
  for (const p of parts) h.update(p).update('\0');
  return h.digest('hex');
};

export interface DriverCache {
  /** Saved costs for this model data, oldest first. */
  costs(dataHash: string): CostCacheEntry[];
  /** Keeps the newest MAX_COSTS of `entries` for this model data. */
  saveCosts(dataHash: string, entries: readonly CostCacheEntry[]): void;
  /** `solver` with each solve saved, and answered from what is saved; `model` is the Outpost's model as JSON. */
  remember(solver: Solver, model: string): Solver;
}

/** The cache in `dir` for the driver build `build` (a hash of its code). */
export function openCache(dir: string, build: string): DriverCache {
  const tag = build.slice(0, 16);
  const solves = join(dir, 'solves');
  const costsFile = (dataHash: string) => join(dir, `costs-${tag}-${dataHash}.json`);
  try {
    mkdirSync(solves, { recursive: true });
    // What older builds left.
    for (const f of readdirSync(dir))
      if (f.startsWith('costs-') && !f.startsWith(`costs-${tag}-`)) rmSync(join(dir, f));
    for (const f of readdirSync(solves)) if (!f.startsWith(`${tag}-`)) rmSync(join(solves, f));
  } catch {
    // Read-only or missing: every read below misses and every write is skipped.
  }
  return {
    costs(dataHash) {
      try {
        return fromJson<CostCacheEntry[]>(readFileSync(costsFile(dataHash), 'utf8'));
      } catch {
        return [];
      }
    },
    saveCosts(dataHash, entries) {
      try {
        writeFileSync(costsFile(dataHash), toJson(entries.slice(-MAX_COSTS)));
      } catch {
        // Not saved: the next run works them out again.
      }
    },
    remember(solver, model) {
      const modelKey = hash(model);
      const fileOf = (request: SolveRequest) =>
        join(solves, `${tag}-${hash(modelKey, toJson(request))}.json`);
      return {
        ...solver,
        async solve(request, options) {
          const file = fileOf(request);
          try {
            return fromJson<SolveResult>(readFileSync(file, 'utf8'));
          } catch {
            // Not saved yet.
          }
          const result = await solver.solve(request, options);
          // A time-limited plan isn't kept: a later solve may do better.
          if (result.diagnostics.every((d) => d.code !== 'time-limit')) {
            try {
              writeFileSync(file, toJson(result));
              trim(solves);
            } catch {
              // Not saved.
            }
          }
          return result;
        },
      };
    },
  };
}

/** Keeps the newest MAX_SOLVES files in `dir`. */
function trim(dir: string): void {
  const files = readdirSync(dir);
  if (files.length <= MAX_SOLVES) return;
  const byAge = files
    .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => a.t - b.t || (a.f < b.f ? -1 : 1));
  for (const { f } of byAge.slice(0, files.length - MAX_SOLVES)) rmSync(join(dir, f));
}
