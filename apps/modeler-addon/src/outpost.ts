/**
 * Reads the open Outpost: what its machines still need (unlinked inputs),
 * what they have spare (unlinked outputs) and which input ports it has.
 * Amounts are Modeler's own, from its live calculator; the save gives the
 * structure. Only recipe nodes and nested Outposts count: logistics nodes,
 * sinks and storage pass things on and are left alone.
 */
import type { Model, Recipe } from '@sps/data';

/** One connector as Modeler's calculator sees it. Fractions as text ("15/2"), null for "?". */
export interface Conn {
  part: string | null;
  rate: string | null;
  flow: string | null;
  links: number;
}

export interface LiveNode {
  i: number;
  count: string | null;
  limit: string | null;
  parent?: number;
  in: Conn[];
  out: Conn[];
}

export interface Live {
  nodes: LiveNode[];
}

export interface RawNode {
  Name: string;
  X: number;
  Y: number;
  Parent?: number;
  Title?: string;
  Max?: string;
  Inputs?: Record<string, unknown[]> | unknown[][];
  InteriorInputs?: unknown[][];
  [key: string]: unknown;
}

export interface Save {
  Data: RawNode[];
  Outpost?: number;
  [key: string]: unknown;
}

/** Where a need sits: input `k` of a node (a nested Outpost's input port too), or output port `k` of the open Outpost. */
export type Slot =
  | { kind: 'in'; node: number; k: number; part: string }
  | { kind: 'op'; node: number; k: number; part: string };

/** Where a supply comes from: output `k` of a node (a nested Outpost's output port too), or input port `k` of the open Outpost. */
export type Source =
  | { kind: 'out'; node: number; k: number; part: string }
  | { kind: 'ip'; node: number; k: number; part: string };

export interface Need {
  slot: Slot;
  item: string;
  rate: number;
  label: string;
}

export interface Spare {
  src: Source;
  item: string;
  rate: number;
  label: string;
  fluid: boolean;
}

export interface Port {
  src: Source;
  item: string;
  /** Something outside feeds it. */
  fed: boolean;
}

export interface Outpost {
  index: number;
  title: string;
  needs: Need[];
  spares: Spare[];
  ports: Port[];
  /** Things left out, in words. */
  skipped: string[];
}

export const OUTPOST = 'Outpost';

/** Item and recipe lookups by the names Modeler uses. */
export interface Names {
  item: Map<string, string>;
  itemName: Map<string, string>;
  recipe: Map<string, Recipe>;
  recipeName: Map<string, string>;
  fluid: Set<string>;
  raw: Set<string>;
}

export function namesOf(model: Model): Names {
  const item = new Map<string, string>();
  for (const i of model.items) {
    item.set(i.name, i.id);
    if (i.datasetName) item.set(i.datasetName, i.id);
  }
  const recipe = new Map<string, Recipe>();
  for (const r of [...model.recipes].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (r.source !== 'dataset') continue;
    const name = r.datasetName ?? r.name;
    if (!recipe.has(name)) recipe.set(name, r);
  }
  const raw = new Set<string>();
  for (const r of model.recipes)
    if (r.kind === 'extraction') for (const o of r.outputs) raw.add(o.item);
  return {
    item,
    itemName: new Map(model.items.map((i) => [i.id, i.datasetName ?? i.name])),
    recipe,
    recipeName: new Map(
      model.recipes
        .filter((r) => r.source === 'dataset')
        .map((r) => [r.id, r.datasetName ?? r.name]),
    ),
    fluid: new Set(model.items.filter((i) => i.form === 'fluid').map((i) => i.id)),
    raw,
  };
}

/** A Modeler fraction as a number: "15/2", "-3", "7"; undefined for "?", "∞" or anything else. */
export function fraction(text: string | null | undefined): number | undefined {
  if (text == null) return undefined;
  const m = /^(-?\d+)(?:\/(\d+))?$/.exec(text.trim());
  if (!m) return undefined;
  const d = m[2] === undefined ? 1 : Number(m[2]);
  return d === 0 ? undefined : Number(m[1]) / d;
}

/** A Max as typed in Modeler: "2", "0.5", ".25", "7/3", " 1 1/3"; undefined when it isn't a number. */
export function maxValue(text: unknown): number | undefined {
  if (typeof text === 'number') return text;
  if (typeof text !== 'string') return undefined;
  const t = text.trim();
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(t);
  if (mixed)
    return Number(mixed[3]) === 0
      ? undefined
      : Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  if (/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return Number(t);
  return fraction(t);
}

/** Below this, per minute, an amount is nothing. */
export const EPS = 1e-6;

export function label(n: RawNode): string {
  return n.Title && n.Title !== '' ? n.Title : n.Name;
}

export function readOutpost(save: Save, live: Live, o: number, names: Names): Outpost {
  const data = save.Data;
  const here = data[o];
  if (!here || here.Name !== OUTPOST) throw new Error('Open an Outpost first.');
  const needs: Need[] = [];
  const spares: Spare[] = [];
  const ports: Port[] = [];
  const skipped: string[] = [];
  const itemOf = (part: string, where: string): string | undefined => {
    const id = names.item.get(part.trim());
    if (id === undefined) skipped.push(`${part} (${where}): not in this recipe data`);
    return id;
  };
  data.forEach((n, i) => {
    if (n.Parent !== o) return;
    const isOutpost = n.Name === OUTPOST;
    if (!isOutpost && !names.recipe.has(n.Name.trim())) return;
    const ln = live.nodes[i];
    if (!ln) return;
    const name = label(n);
    ln.in.forEach((c, k) => {
      if (c.links > 0 || !c.part) return;
      const rate = fraction(c.flow);
      if (rate === undefined) {
        skipped.push(`${c.part} into ${name}: no amount yet ("?")`);
        return;
      }
      if (rate <= EPS) return;
      const item = itemOf(c.part, name);
      if (item !== undefined)
        needs.push({ slot: { kind: 'in', node: i, k, part: c.part }, item, rate, label: name });
    });
    ln.out.forEach((c, k) => {
      if (c.links > 0 || !c.part) return;
      const rate = fraction(c.flow);
      if (rate === undefined || rate <= EPS) return;
      const item = itemOf(c.part, name);
      if (item !== undefined)
        spares.push({
          src: { kind: 'out', node: i, k, part: c.part },
          item,
          rate,
          label: name,
          fluid: names.fluid.has(item),
        });
    });
  });
  const lo = live.nodes[o];
  if (lo) {
    lo.in.forEach((c, k) => {
      if (!c.part) return;
      const item = itemOf(c.part, 'input port');
      if (item !== undefined)
        ports.push({ src: { kind: 'ip', node: o, k, part: c.part }, item, fed: c.links > 0 });
    });
    lo.out.forEach((c, k) => {
      const inside = here.InteriorInputs?.[k] ?? [];
      if (inside.length > 0 || !c.part) return;
      const rate = fraction(c.flow);
      if (rate === undefined || rate <= EPS) return;
      const item = itemOf(c.part, 'output port');
      if (item !== undefined)
        needs.push({
          slot: { kind: 'op', node: o, k, part: c.part },
          item,
          rate,
          label: `${c.part} output port`,
        });
    });
  }
  return { index: o, title: label(here), needs, spares, ports, skipped };
}
