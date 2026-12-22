/**
 * Flowchart areas in the app (A64): the data build's areas from the
 * catalog, and the factory's own names for them.
 */
import type { AreaCatalog, AreaSettings, FactoryGraph } from '@sps/graph';
import type { Catalog } from '../solver/protocol';

/** The catalog's areas as the graph package groups by them. */
export function areaCatalog(
  catalog: Pick<Catalog, 'areas' | 'itemAreas'> & Partial<Pick<Catalog, 'fluids'>>,
): AreaCatalog {
  const at = new Map(Object.entries(catalog.itemAreas));
  const fluids = new Set(catalog.fluids ?? []);
  return {
    areas: catalog.areas,
    itemArea: (item) => at.get(item),
    isFluid: (item) => fluids.has(item),
  };
}

/** Every area a box can move to, by the factory's names, in production order. */
export function areaChoices(
  catalog: Pick<Catalog, 'areas'>,
  settings: AreaSettings | undefined,
): { id: string; name: string }[] {
  return catalog.areas.map((a) => ({
    id: a.id,
    name: settings?.names?.[a.id]?.trim() || a.name,
  }));
}

/**
 * What identifies a plan for auto-collapse (A89): how it is grouped and its
 * nodes, not their rates, so a change of rates alone keeps the user's choice.
 */
export function planKey(graph: FactoryGraph, settings: AreaSettings | undefined): string {
  const how = settings?.off ? 'off' : (settings?.by ?? 'pinch');
  return [how, ...graph.nodes.map((n) => n.id).sort()].join('\n');
}
