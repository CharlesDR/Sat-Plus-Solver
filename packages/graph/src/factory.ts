/**
 * Factory flowchart (docs/ARCHITECTURE.md §T4.6, PLAN M7): a solved plan as a
 * graph of recipe, resource-node, import, target/export and byproduct nodes,
 * joined by one edge per item and producer → consumer pair.
 *
 * Rates come from the plan's own per-recipe flows (`RecipeUsage.inputs` and
 * `outputs`), never `rate × machines`: heater fuel and exhaust run per whole
 * heater and the boiler pair at the boiler load (A17), and only the solver
 * knows which is which.
 *
 * The LP gives totals per item, not who feeds whom, so `allocate` decides
 * (A24). Every node conserves its rates up to the plan's own balance
 * tolerance.
 */
import type { ItemRate, RecipeUsage, SolveResult } from '@sps/solver';

/**
 * `missing`: what a manual plan (A36) needs beyond its imports.
 * `sub-factory`: a factory nested in this one (A53), drawn as one box.
 * `area`: a collapsed area (A63), one box for everything in it.
 */
export type FlowNodeKind =
  'recipe' | 'resource' | 'import' | 'missing' | 'sub-factory' | 'area' | 'target' | 'byproduct';

export interface FlowNode {
  /**
   * `recipe:<id>`, `import:<item>`, `missing:<item>`, `sub:<factory id>`,
   * `target:<item>` or `byproduct:<item>`.
   */
  id: string;
  kind: FlowNodeKind;
  /** Recipe name, or the item name for import/target/byproduct nodes. */
  label: string;
  /** Recipe and resource nodes: the recipe id. */
  recipe?: string;
  /** Machine display name (recipe and resource nodes). */
  machine?: string;
  /** Target nodes of a factory that keeps some (A92): its For links and Kept rates. */
  split?: { forLinks: number; kept: number };
  /** Fractional machine count; whole heaters for heaters (A17); a collapsed area's total. */
  machines?: number;
  machinesCeil?: number;
  /** Heaters only: boiler load 0–1. */
  boilerLoad?: number;
  /**
   * Recipe and resource nodes: the main product (the recipe's first output).
   * Its edges leave from the node's right vertex; other outputs are byproducts
   * and leave from vertices of their own (A40).
   */
  main?: string;
  /** Recipe and resource nodes, and collapsed areas: their draw in MW (negative = generation). */
  power?: number;
  /** Sub-factory nodes: the nested factory's id (A53). */
  factory?: string;
  /** The area it is drawn in (A63), when the plan is grouped; a collapsed area's own id. */
  area?: string;
  /** Node class drawn on (resource nodes). */
  node?: string;
  /** Import/missing/target/byproduct nodes: the item and its rate. */
  item?: string;
  rate?: number;
  /** What flows in and out per minute, merged per item and sorted by item. */
  inputs: ItemRate[];
  outputs: ItemRate[];
}

export interface FlowEdge {
  /** `<source>→<target>:<item>`. */
  id: string;
  source: string;
  target: string;
  item: string;
  itemName: string;
  /** Per minute (MW for power). */
  rate: number;
}

export interface FactoryGraph {
  /** Sorted by kind (imports, resources, recipes, targets, byproducts), then id. */
  nodes: FlowNode[];
  /** Sorted by id. */
  edges: FlowEdge[];
  /** The plan's areas (A63) in production order, when it is grouped. */
  areas?: GraphArea[];
}

/** An area of a grouped plan (A63): a frame around its nodes, or one box when collapsed. */
export interface GraphArea {
  id: string;
  name: string;
  /** Machines and draw (MW, negative = generation) of the recipes in it. */
  machines: number;
  power: number;
  /** Distinct parts crossing its border (A87): coming in (imports too) and going out. */
  ins: number;
  outs: number;
  collapsed?: true;
  /** Preferred vertical place, lowest first, among areas that do not feed each other (A107). */
  rank?: number;
}

/** Display names; ids are shown where a name is missing. */
export interface GraphLabels {
  item?: (id: string) => string | undefined;
  machine?: (id: string) => string | undefined;
}

/** The parts of a solve result the flowchart reads. */
export type FlowchartInput = Pick<
  SolveResult,
  'status' | 'recipes' | 'items' | 'imports' | 'surplus'
>;

const KIND_ORDER: Record<FlowNodeKind, number> = {
  import: 0,
  missing: 1,
  'sub-factory': 2,
  resource: 3,
  recipe: 4,
  area: 5,
  target: 6,
  byproduct: 7,
};

/**
 * A factory nested in the one drawn (A53): what it sends up (`outputs`) and
 * what it takes from the parent (`inputs`), per minute, through links and
 * surplus draws.
 */
export interface SubFactoryFlow {
  id: string;
  name: string;
  inputs: readonly ItemRate[];
  outputs: readonly ItemRate[];
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Positive rates merged per item, sorted by item. */
function merge(flows: readonly ItemRate[]): ItemRate[] {
  const m = new Map<string, number>();
  for (const f of flows) if (f.rate > 0) m.set(f.item, (m.get(f.item) ?? 0) + f.rate);
  return [...m].sort(([a], [b]) => cmp(a, b)).map(([item, rate]) => ({ item, rate }));
}

export const recipeNodeId = (recipe: string) => `recipe:${recipe}`;
export const importNodeId = (item: string) => `import:${item}`;
export const missingNodeId = (item: string) => `missing:${item}`;
export const targetNodeId = (item: string) => `target:${item}`;
export const byproductNodeId = (item: string) => `byproduct:${item}`;
export const subFactoryNodeId = (id: string) => `sub:${id}`;

/**
 * Builds the flowchart of a solved plan. A plan that is not `ok` gives an
 * empty graph. `missing` (a manual plan's shortfall, A36) is taken out of the
 * imports and drawn as its own nodes. Each sub-factory (A53) is one box: what
 * it sends comes out of the imports, and what it takes out of the targets.
 */
export function factoryGraph(
  result: FlowchartInput,
  labels: GraphLabels = {},
  missing: readonly ItemRate[] = [],
  children: readonly SubFactoryFlow[] = [],
): FactoryGraph {
  if (result.status !== 'ok') return { nodes: [], edges: [] };
  const itemName = (id: string) => labels.item?.(id) ?? id;
  const nodes: FlowNode[] = [];

  const recipeNode = (r: RecipeUsage): FlowNode => ({
    id: recipeNodeId(r.id),
    kind: r.node ? 'resource' : 'recipe',
    label: r.name,
    recipe: r.id,
    machine: labels.machine?.(r.machine) ?? r.machine,
    machines: r.machines,
    machinesCeil: r.machinesCeil,
    power: r.powerMW,
    ...(r.boilerLoad !== undefined ? { boilerLoad: r.boilerLoad } : {}),
    ...(r.outputs[0] ? { main: r.outputs[0].item } : {}),
    ...(r.node ? { node: r.node } : {}),
    inputs: merge(r.inputs),
    outputs: merge(r.outputs),
  });
  for (const r of result.recipes) nodes.push(recipeNode(r));
  const lacking = new Map(merge(missing).map((m) => [m.item, m.rate]));
  const sent = new Map(merge(children.flatMap((c) => c.outputs)).map((f) => [f.item, f.rate]));
  const taken = new Map(merge(children.flatMap((c) => c.inputs)).map((f) => [f.item, f.rate]));
  // What is left of an import once its missing and sub-factory parts are drawn apart; a rounding sliver is dropped.
  const imported = merge(result.imports)
    .map((f) => {
      const apart = (lacking.get(f.item) ?? 0) + (sent.get(f.item) ?? 0);
      return { item: f.item, rate: f.rate - apart, total: f.rate };
    })
    .filter((f) => f.rate > 1e-9 * Math.max(1, f.total));
  for (const f of imported)
    nodes.push(endpoint('import', importNodeId(f.item), f, itemName(f.item)));
  for (const [item, rate] of lacking)
    nodes.push(endpoint('missing', missingNodeId(item), { item, rate }, itemName(item)));
  for (const c of [...children].sort((a, b) => cmp(a.id, b.id)))
    nodes.push({
      id: subFactoryNodeId(c.id),
      kind: 'sub-factory',
      label: c.name,
      factory: c.id,
      inputs: merge(c.inputs),
      outputs: merge(c.outputs),
    });
  const demand = merge(result.items.map((i) => ({ item: i.item, rate: i.demand })))
    .map((f) => ({ item: f.item, rate: f.rate - (taken.get(f.item) ?? 0), total: f.rate }))
    .filter((f) => f.rate > 1e-9 * Math.max(1, f.total));
  for (const f of demand) nodes.push(endpoint('target', targetNodeId(f.item), f, itemName(f.item)));
  for (const f of merge(result.surplus))
    nodes.push(endpoint('byproduct', byproductNodeId(f.item), f, itemName(f.item)));
  nodes.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || cmp(a.id, b.id));

  // Per item: who supplies it and who takes it, in node order.
  const supply = new Map<string, { node: string; rate: number }[]>();
  const take = new Map<string, { node: string; rate: number }[]>();
  const push = (m: typeof supply, item: string, node: string, rate: number) => {
    const list = m.get(item);
    if (list) list.push({ node, rate });
    else m.set(item, [{ node, rate }]);
  };
  for (const n of nodes) {
    for (const f of n.outputs) push(supply, f.item, n.id, f.rate);
    for (const f of n.inputs) push(take, f.item, n.id, f.rate);
  }

  const edges: FlowEdge[] = [];
  for (const [item, producers] of supply) {
    const consumers = take.get(item);
    if (!consumers) continue;
    for (const { source, target, rate } of allocate(producers, consumers))
      edges.push({
        id: `${source}→${target}:${item}`,
        source,
        target,
        item,
        itemName: itemName(item),
        rate,
      });
  }
  edges.sort((a, b) => cmp(a.id, b.id));
  return { nodes, edges };
}

/**
 * Splits one item's supply over its consumers in node order (A24): each
 * producer fills consumers in turn until its output is used up. Every node
 * conserves its rate, and an item gets at most producers + consumers − 1
 * edges. Consumers are scaled by Σ supply / Σ demand first, so the plan's own
 * balance residual (≤ 1e-6 relative) never leaves a sliver edge.
 */
export function allocate(
  producers: readonly { node: string; rate: number }[],
  consumers: readonly { node: string; rate: number }[],
): { source: string; target: string; rate: number }[] {
  const supply = producers.reduce((s, p) => s + p.rate, 0);
  const demand = consumers.reduce((s, c) => s + c.rate, 0);
  if (!(supply > 0) || !(demand > 0)) return [];
  const eps = SLIVER * supply;
  const out: { source: string; target: string; rate: number }[] = [];
  let i = 0;
  let j = 0;
  let left = producers[0]!.rate;
  let need = (consumers[0]!.rate * supply) / demand;
  while (i < producers.length && j < consumers.length) {
    const rate = Math.min(left, need);
    if (rate > eps) out.push({ source: producers[i]!.node, target: consumers[j]!.node, rate });
    left -= rate;
    need -= rate;
    if (left <= eps && ++i < producers.length) left = producers[i]!.rate;
    if (need <= eps && ++j < consumers.length) need = (consumers[j]!.rate * supply) / demand;
  }
  return out;
}

/** Edges below this share of an item's supply are rounding leftovers. */
const SLIVER = 1e-12;

function endpoint(kind: FlowNodeKind, id: string, f: ItemRate, label: string): FlowNode {
  const flow = [{ item: f.item, rate: f.rate }];
  return {
    id,
    kind,
    label,
    item: f.item,
    rate: f.rate,
    inputs: kind === 'import' || kind === 'missing' ? [] : flow,
    outputs: kind === 'import' || kind === 'missing' ? flow : [],
  };
}
