/**
 * World-layer result types (docs/ARCHITECTURE.md §T5.2–4.5). Units as in the
 * solver: items/min, fluids m³/min, power MW (positive = consumption).
 */
import type { NodePurity } from '@sps/data';
import type { ItemRate, PowerSummary, SolveRequest, SolveResult, SolveStatus } from '@sps/solver';
import type { Link, ManualEntry } from './document';

/** Solves one factory; injected so the world layer never sees the LP backend (§T1). */
export type SolveFactory = (request: SolveRequest) => Promise<SolveResult>;

/**
 * `ok`: solved, and every incoming link delivers what it draws. `short`:
 * solved, but an upstream factory failed, so a link it draws on is short.
 * `infeasible`: the factory's own solve failed (any status but `ok`).
 * `empty`: solved with nothing to do: no targets, no links and no machines
 * (A75).
 */
export type FactoryStatus = 'empty' | 'ok' | 'short' | 'infeasible';

/**
 * One item's flows in a scope (a factory, a group or the save). Conservation:
 * `produced − consumed + imported + unmet = target + exported + surplus`.
 * `imported`/`exported` are link deliveries crossing the scope's boundary;
 * links inside it cancel out.
 */
export interface LedgerRow {
  item: string;
  produced: number;
  consumed: number;
  /** Targets the scope's solved factories deliver (link demand excluded). */
  target: number;
  imported: number;
  exported: number;
  /**
   * Available supply: byproducts and free disposal, plus a fixed link's
   * delivery its consumer doesn't use. No link draws on it, so all of it is
   * also overproduction.
   */
  surplus: number;
  /** Demand nobody in the save supplies: unassigned imports plus short links. */
  unmet: number;
}

export interface NodeUse {
  node: string;
  used: number;
}

/** What any scope adds up to. */
export interface ScopeTotals {
  /** Items with any flow, sorted by id. */
  ledger: LedgerRow[];
  power: PowerSummary;
  /** Node classes in use, sorted by id. */
  nodes: NodeUse[];
  /** Whole machines to build (Σ `machinesCeil`). */
  machines: number;
}

/** A stats scope's totals (A81): `ScopeTotals` plus what the plan summary also shows. */
export interface ScopeStats extends ScopeTotals {
  /** The factories summed, sorted. */
  factories: string[];
  /** Raw resources extracted, sorted by item. */
  extraction: ItemRate[];
  /** Machines running (Σ plan machines; a heater counts its boiler load). */
  running: number;
}

/** A parent factory with everything below it (A52): "with sub-factories". */
export interface SubtreeTotals extends ScopeTotals {
  /** The parent and every factory below it, sorted. */
  factories: string[];
  /** Links between two of them: hidden when the parent is collapsed. */
  internalLinks: string[];
  /** Links crossing the subtree's boundary. */
  boundaryLinks: string[];
}

export interface FactoryResult extends ScopeTotals {
  id: string;
  /** Raw resources its plan extracts, sorted by item (A33). */
  extraction: ItemRate[];
  name: string;
  groupId?: string;
  /** The factory it sits inside (A49), when that factory exists. */
  parentId?: string;
  /** Its direct sub-factories, sorted (A52); missing when it has none. */
  children?: string[];
  /** Totals with every sub-factory below it (A52); missing when it has none. */
  subtree?: SubtreeTotals;
  /** The worst build state among it and every factory below it that is marked (A52). */
  subtreeBuild?: BuildCheck['state'];
  status: FactoryStatus;
  /** The effective request: defaults, overrides, link demand and link imports. */
  request: SolveRequest;
  /** Memoization key of `request` (§T5.2 step 5); `manual` in manual mode. */
  key: string;
  /** In manual mode (A36), the plan's arithmetic as a result: not solver-checked. */
  result: SolveResult;
  /**
   * Manual mode (A36): what the plan needs beyond its import caps, and what
   * each target gets (a target can come up short), both sorted by item.
   */
  manual?: { missing: ItemRate[]; targets: ItemRate[] };
  /** The plan as recipe groups (A36 entries), sorted; empty when it has no plan. What "Mark as built" stores. */
  plan: ManualEntry[];
  /** Build mark check (A44, §P9.2), when the factory is marked as built. */
  build?: BuildCheck;
  /** Its targets split (A92), by item, sorted; missing when it has none. */
  targets?: TargetSplit[];
  /** Built and held at its build (A92): its links take at most the built For links rate. */
  held?: true;
  /** Held: per item, what its links may take, fixed and pull together (A104), sorted. */
  heldCaps?: ItemRate[];
}

/**
 * One target item of a factory (A92): its For links and Kept rates, what
 * its links take, and the For links rate they leave spare.
 */
export interface TargetSplit {
  item: string;
  forLinks: number;
  kept: number;
  /** What its links ship of the item. */
  taken: number;
  /** `For links − taken`, at least 0: real surplus that links or new consumers can use. */
  spare: number;
}

/**
 * A shortfall (A92): a held built factory that can't keep up with what its
 * pull links ask for. Grouped by root cause: under Hold the extra demand
 * stops at the first held factory, so this is the deepest one that falls short.
 */
export interface Shortfall {
  factory: string;
  item: string;
  /** Per minute asked beyond what it ships. */
  missing: number;
  /**
   * What its pull links may take of the item: its cap less its fixed links;
   * with fixed links above the cap (A104), the whole cap.
   */
  holds: number;
  /** Its short links, sorted. */
  links: string[];
  /** Its fixed links above its cap (A104), by id, with what each ships; absent when none. */
  fixed?: { link: string; delivered: number }[];
  /** Factories its short links feed, sorted. */
  consumers: string[];
  /** Factories further downstream on pull links that feel it, sorted. */
  downstream: string[];
  /** Held built factories upstream (pull links) that scaling it up may drag along, sorted. */
  upstream: string[];
}

/** Recipe group counts, built and now: machines, or whole buildings with whole machines on (A44). */
export interface RecipeChange {
  recipe: string;
  built: number;
  now: number;
}

/** One deficit between a factory's build mark and today's world (A44, §P9.2). */
export type BuildFlag =
  /** Can't get enough inputs: needed beyond what links and imports supply. */
  | { kind: 'inputs-short'; severity: 'error'; items: ItemRate[] }
  /** The build makes less than its targets and links ask for: short per item. */
  | { kind: 'needs-expansion'; severity: 'error'; items: ItemRate[] }
  /** The build extracts more than the factory's resource limit allows. */
  | {
      kind: 'over-resource-limit';
      severity: 'error';
      items: { item: string; rate: number; limit: number }[];
    }
  /** Built recipes no longer in the game data. */
  | { kind: 'recipe-gone'; severity: 'error'; recipes: string[] }
  /** Today's plan adds groups or machines the build lacks. */
  | { kind: 'plan-changed'; severity: 'warning'; changes: RecipeChange[] }
  /** Today's plan only needs fewer machines or fewer groups. */
  | { kind: 'can-reduce'; severity: 'info'; changes: RecipeChange[] }
  /** The game data changed since the mark. */
  | { kind: 'data-changed'; severity: 'info' };

/** What changed since a factory was marked as built. */
export type BuildCause = 'factory-settings' | 'world-settings' | 'links' | 'game-data';

/**
 * A marked factory's check (A44): `matches` with no flags, `note` with info
 * only, `differs` with a warning, `broken` when the build can't run.
 */
export interface BuildCheck {
  state: 'matches' | 'note' | 'differs' | 'broken';
  /** Worst first. */
  flags: BuildFlag[];
  causes: BuildCause[];
  markedAt: string;
}

export interface LinkResult {
  id: string;
  from: string;
  to: string;
  item: string;
  /**
   * `surplus` (A51): no document link; a parent drew on a sub-factory's
   * surplus. Its id is `surplus:<child>:<item>`, and it is never short.
   */
  mode: 'fixed' | 'pull' | 'surplus';
  /** What the producer was asked for: the fixed rate, or the resolved pull rate. */
  requested: number;
  /**
   * What the producer ships: `requested` when it solved, else 0. A manual
   * factory (A36) ships what its plan has left after its targets.
   */
  delivered: number;
  /** What the consumer's plan draws through this link. */
  used: number;
  /** `requested − delivered`. */
  short: number;
  transport?: Link['transport'];
  /** Belts or pipes needed: `ceil(requested / capacity)`, when the tier's capacity is known. */
  carriers?: number;
}

export interface NodePoolRow {
  node: string;
  resource: string;
  purity: NodePurity;
  /** Map count, or the world's `nodePool` edit. */
  pool: number;
  used: number;
  /** Per factory using it, sorted by factory id. */
  byFactory: { factory: string; used: number }[];
  /** Used beyond the pool: a warning, not a constraint (A9). */
  overAllocated: boolean;
}

export interface GroupResult extends ScopeTotals {
  id: string;
  name: string;
  parentId?: string;
  /** Every descendant factory, sorted. */
  factories: string[];
  /** Links between two of its factories: hidden when the group is collapsed. */
  internalLinks: string[];
  /** Links crossing its boundary. */
  boundaryLinks: string[];
}

export interface WorldPower extends PowerSummary {
  /** max(0, net): what "size power plant" closes (single grid, A8). */
  deficitMW: number;
}

interface Diag {
  severity: 'error' | 'warning';
  message: string;
}

export type WorldDiagnostic =
  | (Diag & { code: 'invalid-link'; link: string })
  | (Diag & { code: 'invalid-group'; group: string; factory?: string })
  /** A factory inside an unknown factory, or in a parent cycle (A49). */
  | (Diag & { code: 'invalid-parent'; factory: string })
  | (Diag & { code: 'factory-failed'; factory: string; status: SolveStatus })
  | (Diag & { code: 'link-short'; link: string; item: string; deficit: number })
  | (Diag & {
      code: 'cycle-not-converged';
      factories: string[];
      links: string[];
      iterations: number;
    })
  | (Diag & { code: 'node-over-allocated'; node: string; used: number; pool: number })
  | (Diag & { code: 'import-cost-unsettled'; factories: string[] })
  | (Diag & { code: 'build-drift'; factory: string; state: 'differs' | 'broken' })
  | (Diag & {
      code: 'manual-short';
      factory: string;
      /** Inputs needed beyond the import caps. */
      missing: ItemRate[];
      /** Targets the plan doesn't fully make: what each is short by. */
      targets: ItemRate[];
    });

export interface WorldStats {
  /** Calls to `solveFactory` during this resolve (cache misses). */
  solves: number;
  cacheHits: number;
  /** Resolution passes: 1, or more while linked import costs settle. */
  passes: number;
}

export interface WorldResult extends Omit<ScopeTotals, 'power'> {
  /** Sorted by id. */
  factories: FactoryResult[];
  links: LinkResult[];
  groups: GroupResult[];
  power: WorldPower;
  /** Every node class of the model, sorted by id. */
  nodePool: NodePoolRow[];
  diagnostics: WorldDiagnostic[];
  stats: WorldStats;
  /** Held built factories that can't keep up (A92), sorted by factory, then item. */
  shortfalls: Shortfall[];
}
