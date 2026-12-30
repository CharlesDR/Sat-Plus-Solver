/**
 * "Clean up layout": the Splurger half. Changes only how belts are drawn, never
 * what Modeler calculates:
 *
 * - A Splurger with no Max that takes one belt in and passes it straight on or
 *   splits it (one link in, one or more out) goes; each taker links the source
 *   direct. Modeler balances a connector with several links exactly as it
 *   balances a Splurger, so nothing it calculates moves.
 * - Where two or more machines each link a part to the same two or more
 *   machines (every maker to every taker), one Splurger takes all the lines in
 *   and gives them out, when that draws fewer lines.
 *
 * Priority Splitters, Splurgers with a Max and Splurgers with an open side are
 * never touched, and neither is a Splurger that passes one of the outpost's
 * own input ports on to its output port (a direct port-to-port link drops the
 * part from Modeler's outpost summary). The add-on still checks Modeler's numbers afterwards and puts
 * the Splurgers back if anything moved.
 */
import { OUTPOST, type Live, type RawNode, type Save } from './outpost';

export const SPLURGER = 'Splurger';
const PRIORITY = 'Priority Splitter';

export interface Tidied {
  removed: number;
  added: number;
  /** Old index → new index, or -1 for a node that went. Undefined when no node went. */
  renumber?: number[];
}

type Ref = unknown;

/** The parts of a ref without its bend points. */
function head(r: Ref): unknown[] {
  return Array.isArray(r) ? r.filter((x) => !Array.isArray(x)) : [r];
}

/** Every list of links in the save: a node's inputs (per connector or part) and an Outpost's output ports. */
function listsOf(n: RawNode): { key: string | number; port: boolean; list: Ref[] }[] {
  const out: { key: string | number; port: boolean; list: Ref[] }[] = [];
  const ins = n.Inputs;
  if (Array.isArray(ins))
    ins.forEach((l, k) => Array.isArray(l) && out.push({ key: k, port: false, list: l as Ref[] }));
  else if (ins && typeof ins === 'object')
    for (const [k, l] of Object.entries(ins))
      if (Array.isArray(l)) out.push({ key: k, port: false, list: l as Ref[] });
  (n.InteriorInputs ?? []).forEach(
    (l, k) => Array.isArray(l) && out.push({ key: k, port: true, list: l as Ref[] }),
  );
  return out;
}

export function tidySplurgers(save: Save, o: number): Tidied {
  const data = save.Data;
  const isJunction = (i: number) => data[i]!.Name === SPLURGER || data[i]!.Name === PRIORITY;
  const gone = new Set<number>();
  let added = 0;

  // Pass-through and split-only Splurgers, one at a time (a chain of them collapses one per round).
  for (let changed = true; changed;) {
    changed = false;
    const uses = new Map<number, { list: Ref[]; at: number; outPort: boolean }[]>();
    data.forEach((n, i) => {
      if (gone.has(i)) return;
      for (const { list, port } of listsOf(n))
        list.forEach((r, at) => {
          const from = head(r)[0];
          if (typeof from === 'number')
            uses.set(from, [...(uses.get(from) ?? []), { list, at, outPort: port && i === o }]);
        });
    });
    for (let s = 0; s < data.length; s++) {
      const n = data[s]!;
      if (gone.has(s) || n.Parent !== o || n.Name !== SPLURGER || n.Max !== undefined) continue;
      const ins = Array.isArray(n.Inputs) ? (n.Inputs as Ref[][]) : [];
      const inRefs = ins.flatMap((l) => (Array.isArray(l) ? l : []));
      const outs = uses.get(s) ?? [];
      if (inRefs.length !== 1 || !outs.length) continue;
      const src = head(inRefs[0]);
      const key = JSON.stringify(src);
      // Each taker gets the link straight from the source, unless it already has one or takes from this Splurger twice.
      const lists = new Set(outs.map((u) => u.list));
      if (
        src[0] === s ||
        lists.size !== outs.length ||
        outs.some((u) => u.list.some((r) => JSON.stringify(head(r)) === key))
      )
        continue;
      // Never link one of this outpost's input ports straight to its output port: Modeler then leaves the part out of its summary.
      if (src[0] === o && outs.some((u) => u.outPort)) continue;
      for (const use of outs) use.list[use.at] = src.length === 1 ? src[0] : src;
      gone.add(s);
      changed = true;
      break;
    }
  }

  // Hubs: a part every maker links to every taker, drawn with fewer lines through one Splurger.
  const takers: { node: number; part: string; list: Ref[] }[] = [];
  data.forEach((n, i) => {
    if (
      gone.has(i) ||
      n.Parent !== o ||
      n.Name === OUTPOST ||
      isJunction(i) ||
      Array.isArray(n.Inputs)
    )
      return;
    for (const { key, port, list } of listsOf(n))
      if (!port && typeof key === 'string' && list.length)
        takers.push({ node: i, part: key, list });
  });
  const srcKey = (r: Ref) => JSON.stringify(head(r));
  const byPart = new Map<string, typeof takers>();
  for (const t of takers) byPart.set(t.part, [...(byPart.get(t.part) ?? []), t]);
  for (const [part, ts] of [...byPart].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    // Takers that share the same set of makers, each maker a recipe machine inside this Outpost.
    const groups = new Map<string, typeof ts>();
    for (const t of ts) {
      const keys = [...new Set(t.list.map(srcKey))].sort();
      if (keys.length !== t.list.length || keys.length < 2) continue;
      const ok = t.list.every((r) => {
        const h = head(r);
        const from = h[0];
        return (
          typeof from === 'number' &&
          from !== o &&
          data[from]?.Parent === o &&
          data[from]!.Name !== OUTPOST &&
          !isJunction(from) &&
          (h.length === 1 || h[1] === part)
        );
      });
      if (ok) groups.set(keys.join('|'), [...(groups.get(keys.join('|')) ?? []), t]);
    }
    for (const [keys, group] of groups) {
      const makers = keys.split('|').map((k) => (JSON.parse(k) as unknown[])[0] as number);
      // Every maker must link only to these takers (any other link of theirs could carry this part too),
      // or the hub would join them to more than they feed.
      const mine = new Set(group.map((t) => t.list));
      const elsewhere = data.some(
        (n, i) =>
          !gone.has(i) &&
          listsOf(n).some(
            ({ list }) =>
              !mine.has(list) && list.some((r) => makers.includes(head(r)[0] as number)),
          ),
      );
      if (elsewhere || makers.length + group.length >= makers.length * group.length) continue;
      const hub =
        data.push({
          Name: SPLURGER,
          X: Math.round(
            (Math.max(...makers.map((m) => data[m]!.X)) +
              Math.min(...group.map((t) => data[t.node]!.X))) /
              2,
          ),
          Y: Math.round(group.reduce((a, t) => a + data[t.node]!.Y, 0) / group.length),
          Parent: o,
          Inputs: [makers.map((m) => [m, part])],
        }) - 1;
      for (const t of group) t.list.splice(0, t.list.length, [hub, 0]);
      added++;
    }
  }

  if (!gone.size) return { removed: 0, added };
  // Take the removed Splurgers out of the save: every index after them moves down.
  const renumber: number[] = [];
  let next = 0;
  for (let i = 0; i < data.length; i++) renumber.push(gone.has(i) ? -1 : next++);
  const map = (i: unknown) =>
    typeof i === 'number' && i >= 0 && i < renumber.length ? renumber[i]! : i;
  const rewrite = (r: Ref): Ref => {
    if (typeof r === 'number') return map(r);
    if (Array.isArray(r) && r.length && typeof r[0] === 'number') return [map(r[0]), ...r.slice(1)];
    return r;
  };
  const kept = data.filter((_, i) => !gone.has(i));
  for (const n of kept) {
    if (typeof n.Parent === 'number') n.Parent = map(n.Parent) as number;
    for (const { list } of listsOf(n)) list.forEach((r, k) => (list[k] = rewrite(r)));
  }
  for (const n of kept)
    for (const { list } of listsOf(n))
      for (const r of list)
        if (head(r)[0] === -1) throw new Error('A link still names a removed Splurger.');
  save.Data = kept;
  if (typeof save.Outpost === 'number') save.Outpost = map(save.Outpost) as number;
  return { removed: gone.size, added, renumber };
}

/**
 * The leftovers option: every part that machines inside the Outpost leave on an
 * open output goes through one Splurger per part, whose output stays open.
 * Only machines with at least one link count; a machine with none (a batch
 * row) keeps its outputs as they are. Returns the new Splurgers' indexes, for
 * the layout to put in the right-hand column with the output ports.
 */
export function gatherLeftovers(
  save: Save,
  o: number,
  live: Live,
  isRecipe: (name: string) => boolean,
): number[] {
  const data = save.Data;
  const linked = new Set<number>();
  data.forEach((n, i) => {
    for (const { list } of listsOf(n))
      for (const r of list) {
        const from = head(r)[0];
        if (typeof from === 'number' && list.length) {
          linked.add(from);
          linked.add(i);
        }
      }
  });
  const open = new Map<string, number[]>();
  for (const n of [...live.nodes].sort((a, b) => a.i - b.i)) {
    const node = data[n.i];
    if (!node || node.Parent !== o || !linked.has(n.i) || !isRecipe(node.Name)) continue;
    for (const c of n.out)
      if (c.part && c.links === 0 && c.rate !== null && c.rate !== '0')
        open.set(c.part, [...(open.get(c.part) ?? []), n.i]);
  }
  const added: number[] = [];
  for (const [part, makers] of [...open].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const x = Math.max(...makers.map((m) => data[m]!.X)) + 150;
    const y = Math.round(makers.reduce((a, m) => a + data[m]!.Y, 0) / makers.length);
    added.push(
      data.push({ Name: SPLURGER, X: x, Y: y, Parent: o, Inputs: [makers.map((m) => [m, part])] }) -
        1,
    );
  }
  return added;
}

/** Splurgers inside the Outpost whose output nothing takes: the leftovers, which the layout keeps in the last column. */
export function leftoverSplurgers(save: Save, o: number): number[] {
  const taken = new Set<number>();
  for (const n of save.Data)
    for (const { list } of listsOf(n))
      for (const r of list) {
        const from = head(r)[0];
        if (typeof from === 'number') taken.add(from);
      }
  const out: number[] = [];
  save.Data.forEach((n, i) => {
    if (n.Parent === o && n.Name === SPLURGER && !taken.has(i)) out.push(i);
  });
  return out;
}
