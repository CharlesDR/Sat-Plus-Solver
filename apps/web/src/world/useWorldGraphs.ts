/** The world canvas's graphs: its structure, and the same with the traced item marked. */
import { worldGraph } from '@sps/graph';
import type { World } from '@sps/world';
import { useMemo } from 'react';
import type { WorldSummary } from '../solver/protocol';

const split = (s: string) => (s ? s.split('\u0000') : []);
/** The collapsed ones' ids as one string, so an edit elsewhere keeps the graph. */
const collapsedIds = (list: readonly { id: string; collapsed?: boolean }[]) =>
  list
    .filter((x) => x.collapsed)
    .map((x) => x.id)
    .join('\u0000');

export function useWorldGraphs(
  world: World,
  summary: WorldSummary | undefined,
  itemName: (id: string) => string,
  traceItem: string | undefined,
) {
  const collapsed = useMemo(() => collapsedIds(world.groups), [world.groups]);
  // Factories with sub-factories drawn as one node (A53).
  const collapsedFactories = useMemo(() => collapsedIds(world.factories), [world.factories]);
  const structure = useMemo(
    () =>
      summary &&
      worldGraph(summary, {
        collapsed: split(collapsed),
        collapsedFactories: split(collapsedFactories),
        itemName,
      }),
    [summary, collapsed, collapsedFactories, itemName],
  );
  const traced = useMemo(
    () =>
      summary &&
      worldGraph(summary, {
        collapsed: split(collapsed),
        collapsedFactories: split(collapsedFactories),
        itemName,
        traceItem,
      }),
    [summary, collapsed, collapsedFactories, itemName, traceItem],
  );
  return { structure, traced };
}
