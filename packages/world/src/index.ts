/**
 * @sps/world — world layer: factories, groups, links, resolution, ledgers.
 * Pure TypeScript; depends on the solver's public API only, and reaches the
 * solver through an injected `solveFactory`. See docs/ARCHITECTURE.md §T5.
 */
export const PACKAGE_NAME = '@sps/world';
export * from './document';
export * from './editing';
export * from './migrate';
export * from './persist';
export {
  DEFAULT_PIPE_CAPACITIES,
  resolveWorld,
  type ResolveOptions,
  type ResolveProgress,
} from './resolve';
export { createSolveCache, type SolveCache } from './hash';
export {
  allocateRemaining,
  MINER_SUPPORT_NAME,
  sizePowerPlant,
  unwiredMinerNeeds,
  wireMinerSupport,
  type MinerNeeds,
} from './helpers';
export { scopeStats, type ScopeSource } from './analytics';
export type * from './types';
export {
  discardManual,
  enterManual,
  leaveManual,
  manualEntries,
  revertManual,
  setManualCount,
  undoManual,
} from './manual';
export {
  BUILD_FLAG_LABELS,
  clearBuilt,
  markAllBuilt,
  markBuilt,
  restoreBuild,
  type BuildSource,
} from './built';
export * from './modeler';
export { fixedOverruns, holdCaps, type Overrun } from './hold';
export * from './versions';
