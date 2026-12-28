/**
 * The open Outpost as Modeler's Manual calculator sees it: connectors joined
 * by links. Every connector is a junction of its own, except that a Splurger
 * or Priority Splitter is one junction for all its connectors (Manual mode
 * doesn't use their split rules, so they only pass things on). Modeler
 * balances each junction exactly; a link carries what one junction sends the
 * next, and a plan must never need a link to carry things backwards.
 *
 * Machines are the recipe nodes; their counts may change. Nested Outposts and
 * Dimensional Depots are fixed: they take and give what they do today.
 * Amounts are Modeler's own, from its live calculator; undefined where it
 * shows "?".
 */
import type { Recipe } from '@sps/data';
import { EPS, fraction, label, OUTPOST, type Live, type Names, type Save } from './outpost';

export const PASS = new Set(['Splurger', 'Priority Splitter']);
export const STORE = 'Storage Container';
export const SINK = 'AWESOME Sink';

/** What sits on a junction besides links. `rate` is per machine for machines, today's flow for the rest. */
export type End =
  | { kind: 'machine'; node: number; k: number; rate: number }
  | { kind: 'fixed'; node: number; k: number; rate: number | undefined }
  | { kind: 'port'; k: number; rate: number | undefined; fed: boolean }
  | { kind: 'outPort'; k: number; rate: number | undefined; fed: boolean }
  /** An unlinked input of a Splurger or Priority Splitter: it brings what the junction lacks, like an open input. */
  | { kind: 'open'; node: number; k: number; rate: number | undefined }
  /** An unlinked output of one: what the junction has over goes out there. */
  | { kind: 'spill'; node: number; k: number; rate: number | undefined }
  /** A Storage Container: its input keeps what comes, its output gives what's taken. */
  | { kind: 'store'; node: number; k: number; rate: number | undefined }
  | { kind: 'sink'; node: number; k: number; rate: number | undefined };

/** Where a new link can attach: a connector to link from, or one to link into. */
export type Attach =
  | { kind: 'recipe'; node: number; k: number; part: string }
  | { kind: 'slot'; node: number; k: number }
  | { kind: 'inPort'; k: number }
  | { kind: 'outPort'; k: number };

export interface Junction {
  id: number;
  /** Modeler's part name, and its item in the recipe data (undefined when the data lacks it). */
  part: string;
  item: string | undefined;
  makers: End[];
  takers: End[];
  /** Links into it and out of it, by link id. */
  ins: number[];
  outs: number[];
  /** The connector a new link takes from, and the one a new link feeds. */
  from?: Attach;
  into?: Attach;
}

export interface Link {
  id: number;
  from: number;
  to: number;
}

export interface Machine {
  node: number;
  name: string;
  recipe: Recipe;
  /** Today's count; undefined when Modeler shows "?". */
  count: number | undefined;
  /** The Max entered, when there is one. */
  limit: number | undefined;
  ins: { junction: number; rate: number }[];
  outs: { junction: number; rate: number }[];
}

export interface Fixed {
  node: number;
  name: string;
}

export interface Network {
  outpost: number;
  title: string;
  junctions: Junction[];
  links: Link[];
  machines: Machine[];
  fixed: Fixed[];
  /** Things left out, in words. */
  skipped: string[];
}

/** The parts of a ref without its bend points: the node it names, then its part or slot. */
export function refHead(r: unknown): unknown[] {
  return Array.isArray(r) ? r.filter((x) => !Array.isArray(x)) : [r];
}

export function readNetwork(save: Save, live: Live, o: number, names: Names): Network {
  const data = save.Data;
  const here = data[o];
  if (!here || here.Name !== OUTPOST) throw new Error('Open an Outpost first.');
  const liveOf = new Map(live.nodes.map((n) => [n.i, n]));
  const inside: number[] = [];
  data.forEach((n, i) => n.Parent === o && inside.push(i));
  const isInside = new Set(inside);
  const skipped: string[] = [];
  const partsOf = (i: number, out: boolean) =>
    (liveOf.get(i)?.[out ? 'out' : 'in'] ?? []).map((c) => c.part);

  // Connector keys: `${node}:in:${k}` / `${node}:out:${k}`; the Outpost's ports `${o}:ip:${k}` / `${o}:op:${k}`.
  // A pass-through node's connectors all share the key `${node}:hub`.
  const keyOf = (node: number, side: 'in' | 'out' | 'ip' | 'op', k: number) =>
    node !== o && PASS.has(data[node]!.Name) ? `${node}:hub` : `${node}:${side}:${k}`;
  const junctions = new Map<string, Junction>();
  const junction = (key: string, part: string | null | undefined): Junction => {
    let j = junctions.get(key);
    if (!j)
      junctions.set(
        key,
        (j = {
          id: junctions.size,
          part: part ?? '',
          item: undefined,
          makers: [],
          takers: [],
          ins: [],
          outs: [],
        }),
      );
    if (!j.part && part) j.part = part;
    return j;
  };
  const links: Link[] = [];
  const linked = new Set<string>();
  // Links: every ref of a node inside, and of the Outpost's output ports. A ref names its source's
  // output by slot or part; a bare node number means the output carrying this input's part.
  const read = (refs: unknown[], to: string, part: string | null | undefined) => {
    for (const r of refs) {
      const [from, second] = refHead(r);
      if (typeof from !== 'number') continue;
      const slotIn = (list: (string | null)[]) => {
        if (typeof second === 'number') return second;
        const p = typeof second === 'string' ? second : part;
        return Math.max(0, p ? list.indexOf(p) : 0);
      };
      let src: string;
      if (from === o) src = keyOf(o, 'ip', slotIn(partsOf(o, false)));
      else if (isInside.has(from)) src = keyOf(from, 'out', slotIn(partsOf(from, true)));
      else continue;
      const a = junction(src, part);
      const b = junction(to, part);
      const id = links.push({ id: links.length, from: a.id, to: b.id }) - 1;
      a.outs.push(id);
      b.ins.push(id);
      linked.add(src);
      linked.add(to);
    }
  };
  for (const t of inside) {
    const ins = data[t]!.Inputs;
    if (Array.isArray(ins))
      ins.forEach(
        (refs, k) => Array.isArray(refs) && read(refs, keyOf(t, 'in', k), partsOf(t, false)[k]),
      );
    else if (ins)
      for (const [part, refs] of Object.entries(ins))
        if (Array.isArray(refs))
          read(refs, keyOf(t, 'in', Math.max(0, partsOf(t, false).indexOf(part))), part);
  }
  (here.InteriorInputs ?? []).forEach(
    (refs, k) => Array.isArray(refs) && read(refs, keyOf(o, 'op', k), partsOf(o, true)[k]),
  );

  const machines: Machine[] = [];
  const fixed: Fixed[] = [];
  for (const i of inside) {
    const n = data[i]!;
    const ln = liveOf.get(i);
    if (!ln) continue;
    const name = label(n);
    if (PASS.has(n.Name)) {
      const j = junction(`${i}:hub`, (ln.in[0] ?? ln.out[0])?.part);
      // Modeler balances a pass-through node's linked inputs against its linked outputs. A side
      // with no link at all is open: it brings (or takes) whatever the other side needs. An
      // unlinked end on a side that has a link carries nothing (46 of 46 such ends in his save).
      // A new link on an open side would close it, so taps and feeds go only on linked sides.
      if (ln.in.some((c) => c.links > 0)) j.into = { kind: 'slot', node: i, k: 0 };
      else
        ln.in.forEach((c, k) =>
          j.makers.push({ kind: 'open', node: i, k, rate: fraction(c.flow) }),
        );
      if (ln.out.some((c) => c.links > 0)) j.from = { kind: 'slot', node: i, k: 0 };
      else
        ln.out.forEach((c, k) =>
          j.takers.push({ kind: 'spill', node: i, k, rate: fraction(c.flow) }),
        );
      continue;
    }
    if (n.Name === STORE || n.Name === SINK) {
      ln.in.forEach((c, k) => {
        const key = keyOf(i, 'in', k);
        if (!linked.has(key)) return;
        junction(key, c.part).takers.push({
          kind: n.Name === STORE ? 'store' : 'sink',
          node: i,
          k,
          rate: fraction(c.flow),
        });
      });
      ln.out.forEach((c, k) => {
        const key = keyOf(i, 'out', k);
        if (!linked.has(key)) return;
        const j = junction(key, c.part);
        j.makers.push({ kind: 'store', node: i, k, rate: fraction(c.flow) });
        j.from = { kind: 'slot', node: i, k };
      });
      continue;
    }
    const recipe = names.recipe.get(n.Name.trim());
    if (recipe && n.Name !== OUTPOST) {
      const m: Machine = {
        node: i,
        name,
        recipe,
        count: fraction(ln.count),
        limit: fraction(ln.limit),
        ins: [],
        outs: [],
      };
      ln.in.forEach((c, k) => {
        const rate = fraction(c.rate);
        if (!c.part || rate === undefined) return;
        const j = junction(keyOf(i, 'in', k), c.part);
        j.takers.push({ kind: 'machine', node: i, k, rate });
        j.into ??= { kind: 'recipe', node: i, k, part: c.part };
        m.ins.push({ junction: j.id, rate });
      });
      ln.out.forEach((c, k) => {
        const rate = fraction(c.rate);
        if (!c.part || rate === undefined) return;
        const j = junction(keyOf(i, 'out', k), c.part);
        j.makers.push({ kind: 'machine', node: i, k, rate });
        j.from ??= { kind: 'recipe', node: i, k, part: c.part };
        m.outs.push({ junction: j.id, rate });
      });
      machines.push(m);
      continue;
    }
    // Nested Outposts and depots: they stay as they are. Unlinked, a connector counts only when
    // it carries something: an open input or a spare output of a nested Outpost.
    let any = false;
    ln.in.forEach((c, k) => {
      const rate = fraction(c.flow);
      const key = keyOf(i, 'in', k);
      if (!c.part || (!linked.has(key) && !(rate !== undefined && rate > EPS))) return;
      const j = junction(key, c.part);
      j.takers.push({ kind: 'fixed', node: i, k, rate });
      j.into ??= { kind: 'slot', node: i, k };
      any = true;
    });
    ln.out.forEach((c, k) => {
      const rate = fraction(c.flow);
      const key = keyOf(i, 'out', k);
      if (!c.part || (!linked.has(key) && !(rate !== undefined && rate > EPS))) return;
      const j = junction(key, c.part);
      j.makers.push({ kind: 'fixed', node: i, k, rate });
      j.from ??= { kind: 'slot', node: i, k };
      any = true;
    });
    if (any) fixed.push({ node: i, name });
  }
  const lo = liveOf.get(o);
  lo?.in.forEach((c, k) => {
    if (!c.part) return;
    const j = junction(keyOf(o, 'ip', k), c.part);
    j.makers.push({ kind: 'port', k, rate: fraction(c.flow), fed: c.links > 0 });
    j.from = { kind: 'inPort', k };
  });
  lo?.out.forEach((c, k) => {
    const key = keyOf(o, 'op', k);
    // An output port with nothing inside linked to it counts only when the parent takes something from it.
    if (!c.part || (!linked.has(key) && !((fraction(c.flow) ?? 0) > EPS))) return;
    const j = junction(key, c.part);
    j.takers.push({ kind: 'outPort', k, rate: fraction(c.flow), fed: c.links > 0 });
    j.into = { kind: 'outPort', k };
  });

  const list = [...junctions.values()];
  for (const j of list) {
    j.item = names.item.get(j.part.trim());
    if (j.item === undefined && j.part) skipped.push(`${j.part}: not in this recipe data`);
  }
  return {
    outpost: o,
    title: label(here),
    junctions: list,
    links,
    machines,
    fixed,
    skipped: [...new Set(skipped)],
  };
}
