/**
 * Layout score harness (A43): lays out a fixed set of plans on the full SF+
 * model, as the app does, and scores each layout. `fixtures/layout/scores.json`
 * holds the scores the current layout must not fall below; the test in
 * `layout-score.test.ts` checks them.
 *
 *   pnpm layout-score            prints the scores next to the baseline
 *   pnpm layout-score --update   writes the current scores as the baseline
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Model } from '@sps/data';
import {
  autoCollapsed,
  factoryGraph,
  groupAreas,
  layoutFactoryGraph,
  layoutScore,
  type AreaCatalog,
  type GraphLabels,
  type LayoutScore,
} from '@sps/graph';
import { createHighsBackend, createSolver, type SolveRequest } from '@sps/solver';
import { createWorld, factorySolveRequest } from '@sps/world';
import ELK from 'elkjs/lib/elk.bundled.js';
import { ROOT, runPipeline } from './build-data';
import { factoryNamed, playedWorld } from './played-world';

/**
 * The plans every layout change is measured on: two everyday plans with the
 * app's default settings, and the 150-node benchmark from the M7 test.
 */
const appDefaults = (item: string, rate: number) => (model: Model) => {
  const world = createWorld();
  world.factories[0]!.request.targets = [{ item, rate }];
  // Miner fluid made here, as the app planned when the baseline was measured
  // (a new world supplies it from outside since A69, which gives other plans).
  world.defaults.minerFluidSupply = 'local';
  // Simplicity off, as the app planned when the baseline was measured (A73
  // gives plastic a shorter plan, which would be a different drawing).
  world.defaults.simplicity = false;
  // Plain O2 weights, as the app planned when the baseline was measured (A85
  // likely usage picks other routes, which would be a different drawing).
  return factorySolveRequest(world, { ...model, scarcityUsage: {} }, world.factories[0]!.id);
};
const warpDrive = (): SolveRequest => ({
  targets: [{ item: 'ballistic-warp-drive', rate: 1 }],
  recipes: { alternates: true },
  minBranch: 0,
});
/** The biggest factory of Charles's save (AR-5), with its own settings: 4-4, alternates, no fluid modules. */
const ph2DepotA = (model: Model): SolveRequest => {
  const world = playedWorld();
  return factorySolveRequest(world, model, factoryNamed(world, 'Ph2DepotA').id);
};

export interface ScorePlan {
  request: (model: Model) => SolveRequest;
  /** Drawn in part-type (A63) or pinch-point (A87) areas; missing = grouping off. */
  by?: 'parts' | 'pinch';
  /** Big areas collapsed, as the app opens a plan of this size (A89). */
  collapsed?: true;
}
export const SCORE_PLANS: Record<string, ScorePlan> = {
  'plastic-20': { request: appDefaults('plastic', 20) },
  'reinforced-iron-plate-5': { request: appDefaults('reinforced-iron-plate', 5) },
  'ballistic-warp-drive-1': { request: warpDrive },
  'plastic-20-areas': { request: appDefaults('plastic', 20), by: 'parts' },
  'ballistic-warp-drive-1-areas': { request: warpDrive, by: 'parts' },
  // Pinch-point areas (A87) are the app's default, and the last two are drawn as it opens them.
  'plastic-20-pinch': { request: appDefaults('plastic', 20), by: 'pinch' },
  'ballistic-warp-drive-1-pinch': { request: warpDrive, by: 'pinch' },
  'ballistic-warp-drive-1-opened': { request: warpDrive, by: 'pinch', collapsed: true },
  'ph2depota-opened': { request: ph2DepotA, by: 'pinch', collapsed: true },
};

/** The data build's areas (A63), as the app reads them. */
export function areaCatalog(model: Model): AreaCatalog | undefined {
  if (!model.areas) return undefined;
  const at = new Map(model.items.map((i) => [i.id, i.area]));
  const fluids = new Set(model.items.filter((i) => i.form === 'fluid').map((i) => i.id));
  return { areas: model.areas, itemArea: (id) => at.get(id), isFluid: (id) => fluids.has(id) };
}

/**
 * The app's flowchart icon sizes (apps/web `ICON_SIZE` and `LABEL_ICON_SIZE`),
 * so nodes and labels are sized as drawn.
 */
const ICON_SIZE = 32;
const LABEL_ICON_SIZE = 16;

const BASELINE = join(ROOT, 'fixtures', 'layout', 'scores.json');

export interface Baseline {
  /** No layout may bring a gap between two boxes closer than this, px. */
  minGapFloor: number;
  plans: Record<string, LayoutScore & { nodes: number }>;
}

export function loadBaseline(): Baseline {
  return JSON.parse(readFileSync(BASELINE, 'utf8')) as Baseline;
}

export async function scorePlans(
  model: Model,
): Promise<Record<string, LayoutScore & { nodes: number }>> {
  const item = new Map(model.items.map((i) => [i.id, i.name]));
  const machine = new Map(model.machines.map((m) => [m.id, m.name]));
  const labels: GraphLabels = { item: (id) => item.get(id), machine: (id) => machine.get(id) };
  const solver = createSolver(model, createHighsBackend());
  const out: Record<string, LayoutScore & { nodes: number }> = {};
  for (const [name, { request, by, collapsed }] of Object.entries(SCORE_PLANS)) {
    const result = await solver.solve(request(model));
    if (result.status !== 'ok') throw new Error(`${name} did not solve: ${result.status}`);
    const flat = factoryGraph(result, labels);
    const group = (shut?: ReadonlySet<string>) =>
      by ? groupAreas(flat, areaCatalog(model), { by }, shut) : flat;
    const whole = group();
    if (by && !whole.areas) throw new Error(`${name} is not drawn in areas`);
    const shut = collapsed ? autoCollapsed(whole) : undefined;
    if (shut?.size === 0) throw new Error(`${name} opens with no area collapsed`);
    const graph = shut ? group(shut) : whole;
    const layout = await layoutFactoryGraph(graph, new ELK(), {
      iconSize: ICON_SIZE,
      labelIconSize: LABEL_ICON_SIZE,
    });
    out[name] = { nodes: graph.nodes.length, ...layoutScore(layout) };
  }
  return out;
}

async function main() {
  const { result } = await runPipeline();
  const scores = await scorePlans(result.model!);
  const base = (() => {
    try {
      return loadBaseline();
    } catch {
      return undefined;
    }
  })();
  for (const [name, s] of Object.entries(scores)) {
    const b = base?.plans[name];
    console.log(name);
    for (const [k, v] of Object.entries(s))
      console.log(
        `  ${k.padEnd(11)} ${String(v).padStart(12)}${b ? `   (baseline ${b[k as keyof typeof b]})` : ''}`,
      );
  }
  if (process.argv.includes('--update')) {
    const next: Baseline = { minGapFloor: base?.minGapFloor ?? 0, plans: scores };
    writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`Wrote ${BASELINE}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
