/**
 * Writes a plan into the open Outpost of the save. Each new recipe group is
 * one new node; existing machines get their planned counts. Per part, the
 * plan's makers (new nodes, taps on the Outpost's belts, new input ports) are
 * linked to its takers (new nodes, injections into the belts): directly when
 * one side has one member, through a Splurger otherwise. A tap links from the
 * connector the plan draws on, an injection into the one it feeds. Modeler sends a linked
 * output's whole flow on, so what the plan leaves of a part that is also used
 * goes to an AWESOME Sink. Raw resources stay open for miners: a new node's
 * input is left unlinked, or a new input port of the Outpost brings it.
 *
 * `Max` goes only where Modeler's Manual calculator needs it (A58's idea):
 * with the balance at every linked belt of the whole save and every Max
 * there is, the fewest more counts that fix every machine in the Outpost.
 * A machine that had a Max keeps one, at its new count.
 */
import { MW_ITEM_ID, type Model, type Recipe } from '@sps/data';
import type { RecipeUsage } from '@sps/solver';
import { countText } from '@sps/world';
import {
  eliminator,
  fromNumber,
  fromText,
  mul,
  q,
  sub,
  text,
  toNumber,
  ZERO,
  type Q,
} from './exact';
import type { Junction } from './network';
import {
  EPS,
  fraction,
  label,
  maxValue,
  OUTPOST,
  type Live,
  type Names,
  type RawNode,
  type Save,
} from './outpost';
import { isPseudo, type Planned } from './plan';

const SPLURGER = 'Splurger';
const PRIORITY = 'Priority Splitter';
const STORE = 'Storage Container';
const SINK = 'AWESOME Sink';
/** What an AWESOME Sink takes per minute at a count of 1 (Modeler's default capacity). */
const SINK_RATE = 60;
/** A Max may differ from the plan's count by this much (relative), for a shorter fraction. */
const MAX_TOL = 1e-9;
/**
 * Solver noise. The plan's belt steps move LINK_RATE (1e4) per minute per
 * unit, so the solver's tolerance on them shows as up to about 1e-4 per minute
 * of a part: a flow that small is nothing, and a count below ZERO_COUNT is 0.
 */
const NOISE_FLOW = 1e-4;
const ZERO_COUNT = 1e-5;
/** The counts written may differ from the plan's by this much (relative, or absolute below 1): the noise above, made exact. */
const DRIFT = 1e-3;
/** Below this (relative to a row's largest coefficient) a coefficient is rounding noise. */
const PIN_TOL = 1e-9;

export interface Group {
  recipe: Recipe;
  usage: RecipeUsage;
  index?: number;
}

export interface Written {
  save: Save;
  groups: Group[];
  /** Every machine in the Outpost (and each new one) → the count Modeler should show. */
  expect: { i: number; count: number; name: string }[];
  /** Existing machines whose count changes. */
  changed: { i: number; name: string; from: number | undefined; to: number }[];
  /** Spare outputs the plan draws on. */
  uses: { item: string; rate: number; label: string; partial: boolean }[];
  /** Parts brought in through a new input port, not raw. */
  imports: { item: string; rate: number }[];
  /** Raw resources: for miners, at an open input or a new input port. */
  open: { item: string; rate: number; port: boolean }[];
  /** Open inputs that stay open: nothing here can make their part. */
  leftOpen: { item: string; rate: number }[];
  sunk: { item: string; rate: number }[];
  leftovers: { item: string; rate: number }[];
  /** Open inputs the plan now links up, and how many there were. */
  filled: number;
  needs: number;
  splurgers: number;
  sinks: number;
  ports: number;
  pins: number;
  /** Machines left without a Max so that a port showing "?" today stays "?". */
  unpinned: number[];
}

type Taker =
  | { kind: 'group'; g: Group; rate: number }
  | { kind: 'inject'; j: Junction; rate: number; need: boolean }
  | { kind: 'sink'; rate: number };
type Maker =
  | { kind: 'group'; g: Group; rate: number }
  | { kind: 'tap'; j: Junction; rate: number }
  /** A new input port; `meter` is the Splurger it comes in through, when its amount must be fixed. */
  | { kind: 'port'; rate: number; meter?: number | undefined };

/** Connector parts and rates of a node: Modeler's own for the nodes it has, the recipe's for new ones. */
export interface Shapes {
  ins: (i: number) => { part: string | null; rate: number | undefined }[];
  outs: (i: number) => { part: string | null; rate: number | undefined }[];
}

export function shapesOf(save: Save, live: Live, names: Names): Shapes {
  const known = new Map(live.nodes.map((n) => [n.i, n]));
  const conv = (list: { part: string | null; rate: string | null }[]) =>
    list.map((c) => ({ part: c.part, rate: fraction(c.rate) }));
  const recipeSide = (i: number, out: boolean) => {
    const r = names.recipe.get(save.Data[i]!.Name.trim());
    if (!r) return undefined;
    const nameOf = (x: { item: string }) => names.itemName.get(x.item) ?? x.item;
    return (out ? r.outputs.filter((x) => x.item !== MW_ITEM_ID) : r.inputs).map((x) => ({
      part: nameOf(x),
      rate: x.rate,
    }));
  };
  const side = (i: number, out: boolean) => {
    const k = known.get(i);
    if (k) return conv(out ? k.out : k.in);
    const r = recipeSide(i, out);
    if (r) return r;
    const n = save.Data[i]!;
    if (n.Name === SINK) return out ? [] : [{ part: null, rate: SINK_RATE }];
    return [{ part: null, rate: undefined }];
  };
  return { ins: (i) => side(i, false), outs: (i) => side(i, true) };
}

export function writePlan(
  save: Save,
  live: Live,
  planned: Planned,
  model: Model,
  names: Names,
): Written {
  const out: Save = JSON.parse(JSON.stringify(save)) as Save;
  const data = out.Data;
  const prep = planned.prepared;
  const network = prep.network;
  const o = network.outpost;
  const result = planned.result;
  const recipeById = new Map(model.recipes.map((r) => [r.id, r]));
  const partName = (item: string) => names.itemName.get(item) ?? item;
  const machineOf = new Map(network.machines.map((m) => [m.node, m]));
  const shapeOf = new Map(prep.shapes.map((s) => [s.junction.id, s]));

  const groups: Group[] = [];
  const raw = new Map<string, number>();
  for (const u of [...result.recipes].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (isPseudo(u.id) || u.machines <= 0) continue;
    const r = recipeById.get(u.id);
    if (!r) continue;
    if (r.kind === 'extraction') {
      for (const x of u.outputs) raw.set(x.item, (raw.get(x.item) ?? 0) + x.rate);
      continue;
    }
    groups.push({ recipe: r, usage: u });
  }
  const surplus = new Map(
    result.surplus.filter((s) => !isPseudo(s.item)).map((s) => [s.item, s.rate]),
  );
  const items = new Set<string>();
  for (const g of groups)
    for (const x of [...g.usage.inputs, ...g.usage.outputs]) items.add(x.item);
  for (const l of [...planned.taps, ...planned.injections]) items.add(l.item);
  for (const item of planned.newPorts.keys()) items.add(item);
  items.delete(MW_ITEM_ID);

  // New nodes in columns below what the Outpost holds, deepest suppliers on the left (the layout moves them after).
  const kids = data.filter((n) => n.Parent === o && n.Name !== OUTPOST);
  const xs = kids.map((n) => n.X);
  const ys = kids.map((n) => n.Y);
  const left = xs.length ? Math.min(...xs) : 0;
  const bottom = ys.length ? Math.max(...ys) : 0;
  groups.forEach((g, k) => {
    g.index =
      data.push({
        Name: names.recipeName.get(g.recipe.id) ?? g.recipe.name,
        X: Math.round(left + (k % 8) * 300),
        Y: Math.round(bottom + 320 + Math.floor(k / 8) * 200),
        Parent: o,
        Inputs: {},
      }) - 1;
  });
  const at = (i: number) => ({ x: data[i]!.X, y: data[i]!.Y });

  // Existing machines: new counts. One that had a Max gets the new count as its Max.
  const changed: Written['changed'] = [];
  const value = new Map<number, number>();
  for (const [node, count] of planned.counts) {
    const m = machineOf.get(node)!;
    value.set(node, count);
    if (m.count !== undefined && Math.abs(count - m.count) <= ZERO_COUNT * Math.max(1, m.count))
      continue;
    changed.push({ i: node, name: m.name, from: m.count, to: count });
    if (data[node]!.Max !== undefined) data[node]!.Max = countText(count, MAX_TOL);
  }

  // Ports: a new input port of the Outpost, made once per part that needs one.
  const here = data[o]!;
  const portOf = new Map<string, number>();
  const newPort = (item: string) => {
    let k = portOf.get(item);
    if (k === undefined) {
      const list = (Array.isArray(here.Inputs) ? here.Inputs : (here.Inputs = [])) as unknown[][];
      k = list.push([]) - 1;
      portOf.set(item, k);
    }
    return k;
  };
  /**
   * The ref list of input `k` (carrying `part`) of node `n`, in whichever form
   * its Inputs already has: a list per slot, or a list per part. A node with
   * no Inputs yet gets `fresh`'s form.
   */
  const inputList = (
    n: RawNode,
    k: number,
    part: string | null | undefined,
    fresh: 'slot' | 'part',
  ): unknown[] => {
    if (n.Inputs === undefined) n.Inputs = fresh === 'part' ? {} : [];
    if (!Array.isArray(n.Inputs)) {
      if (!part) throw new Error(`Can't link into input ${k} of ${label(n)}: its part is unknown.`);
      return ((n.Inputs as Record<string, unknown[]>)[part] ??= []);
    }
    const list = n.Inputs as unknown[][];
    while (list.length <= k) list.push([]);
    return list[k]!;
  };
  const listSlot = (n: RawNode, k: number, part?: string | null) => inputList(n, k, part, 'slot');
  const partSlot = (n: RawNode, part: string, k = 0) => inputList(n, k, part, 'part');
  /** A ref to the connector a tap links from. */
  const refFrom = (j: Junction): unknown[] => {
    const f = j.from;
    if (!f) throw new Error(`Nothing on the ${j.part} belt to link from.`);
    if (f.kind === 'inPort') return [o, f.k];
    if (f.kind === 'recipe') return [f.node, f.part];
    if (f.kind === 'slot') return [f.node, f.k];
    throw new Error(`Can't link from an output port (${j.part}).`);
  };
  /** Links `ref` into the connector an injection feeds. */
  const linkInto = (j: Junction, ref: unknown[]) => {
    const t = j.into;
    if (!t) throw new Error(`Nothing on the ${j.part} belt to link to.`);
    if (t.kind === 'outPort') {
      const list = (here.InteriorInputs ??= []);
      while (list.length <= t.k) list.push([]);
      list[t.k]!.push(ref);
    } else if (t.kind === 'recipe') partSlot(data[t.node]!, t.part, t.k).push(ref);
    else if (t.kind === 'slot') listSlot(data[t.node]!, t.k, j.part).push(ref);
    else throw new Error(`Can't link into an input port (${j.part}).`);
  };

  const refOf = (m: Maker, item: string): unknown[] => {
    if (m.kind === 'group') return [m.g.index!, partName(item)];
    if (m.kind === 'tap') return refFrom(m.j);
    if (m.meter !== undefined) return [m.meter, 0];
    return [o, newPort(item)];
  };
  /** Feeds into an output port that come in through a Splurger with a Max (see below). */
  const metered = new Map<Taker, number>();
  const link = (t: Taker | { kind: 'hub'; index: number }, item: string, ref: unknown[]) => {
    if (t.kind === 'group') partSlot(data[t.g.index!]!, partName(item)).push(ref);
    else if (t.kind === 'inject') {
      const m = metered.get(t);
      if (m !== undefined) listSlot(data[m]!, 0).push(ref);
      else linkInto(t.j, ref);
    } else if (t.kind === 'hub') listSlot(data[t.index]!, 0).push(ref);
  };

  const written = {
    uses: [] as Written['uses'],
    imports: [] as Written['imports'],
    open: [] as Written['open'],
    leftOpen: [] as Written['leftOpen'],
    sunk: [] as Written['sunk'],
    leftovers: [] as Written['leftovers'],
    splurgers: 0,
    sinks: 0,
    ports: 0,
  };
  const newSinks = new Map<number, number>();
  /** Splurgers that meter a new input port, and what they let through. */
  const meters = new Map<number, number>();
  const filled = new Set<number>();

  for (const item of [...items].sort()) {
    const madeBy: Maker[] = [];
    const takenBy: Taker[] = [];
    for (const g of groups) {
      const made = g.usage.outputs.find((x) => x.item === item)?.rate ?? 0;
      const taken = g.usage.inputs.find((x) => x.item === item)?.rate ?? 0;
      if (made > EPS) madeBy.push({ kind: 'group', g, rate: made });
      if (taken > EPS) takenBy.push({ kind: 'group', g, rate: taken });
    }
    let extra = surplus.get(item) ?? 0;
    // The solve's belts move 1e4 per step, so a few millionths of a part per minute is rounding, not a leftover.
    if (extra <= NOISE_FLOW) extra = 0;
    for (const t of planned.taps) {
      if (t.item !== item) continue;
      const s = shapeOf.get(t.junction)!;
      const j = s.junction;
      madeBy.push({ kind: 'tap', j, rate: t.rate });
      if (s.spare) {
        // A spare output drawn on in part: Modeler sends a linked output's whole flow on, so the rest goes to a sink.
        let made = 0;
        for (const m of j.makers)
          if (m.kind === 'machine')
            made += m.rate * (value.get(m.node) ?? machineOf.get(m.node)?.count ?? 0);
          else if (m.kind === 'fixed') made += m.rate ?? 0;
        const partial = t.rate < made - EPS * Math.max(1, made);
        if (partial) extra += made - t.rate;
        const who = j.makers.find((m) => m.kind === 'machine' || m.kind === 'fixed') as
          { node: number } | undefined;
        written.uses.push({
          item,
          rate: t.rate,
          label: who ? label(data[who.node]!) : j.part,
          partial,
        });
      }
    }
    for (const inj of planned.injections) {
      if (inj.item !== item) continue;
      const s = shapeOf.get(inj.junction)!;
      takenBy.push({ kind: 'inject', j: s.junction, rate: inj.rate, need: s.need });
    }
    const brought = planned.newPorts.get(item) ?? 0;
    let mined = raw.get(item) ?? 0;
    // What miners make beyond what's used (a mining byproduct) is theirs to deal with: they just make less here.
    if (mined > EPS && extra > EPS) {
      const cut = Math.min(mined, extra);
      mined -= cut;
      extra -= cut;
    }
    const port = brought + mined;
    // A tap links an existing connector, which then sends all it draws on: what nothing takes goes to a sink.
    if (takenBy.length === 0 && !madeBy.some((m) => m.kind === 'tap')) {
      if (extra > EPS) written.leftovers.push({ item, rate: extra });
      continue;
    }
    // Only miners make it, and it only feeds open inputs: they stay open.
    if (
      madeBy.length === 0 &&
      brought <= EPS &&
      takenBy.every((t) => t.kind === 'group' || (t.kind === 'inject' && t.need))
    ) {
      if (mined > EPS) written.open.push({ item, rate: mined, port: false });
      continue;
    }
    if (port > EPS) {
      // A port nothing feeds outside brings any amount, so Modeler balances nothing on the belt it joins.
      // When that belt reaches one of the Outpost's ports (an output, or an input the parent feeds), the
      // parent would lose sight of that port's amount: the new port comes in through a Splurger whose Max
      // is its amount, so that belt still balances.
      const fedPort = (j: Junction) =>
        j.makers.some((m) => m.kind === 'port' && m.fed) || j.into?.kind === 'outPort';
      let meter: number | undefined;
      if (
        madeBy.some((m) => m.kind === 'tap' && fedPort(m.j)) ||
        takenBy.some((t) => t.kind === 'inject' && fedPort(t.j))
      ) {
        meter =
          data.push({
            Name: SPLURGER,
            X: left - 300,
            Y: bottom + 200,
            Parent: o,
            Inputs: [[[o, newPort(item)]]],
          }) - 1;
        // A first Max, so the balances below count it; the exact one is set with the others.
        data[meter]!.Max = countText(port, MAX_TOL);
        meters.set(meter, port);
        written.splurgers++;
      }
      madeBy.push({ kind: 'port', rate: port, meter });
      if (mined > EPS) written.open.push({ item, rate: mined, port: true });
      if (brought > EPS) written.imports.push({ item, rate: brought });
      written.ports++;
    }
    for (const t of takenBy) if (t.kind === 'inject' && t.need) filled.add(t.j.id);
    // A new maker whose whole output is the leftover stays unlinked instead of feeding a sink.
    if (extra > EPS) {
      const spareMaker = madeBy.findIndex(
        (m) => m.kind === 'group' && Math.abs(m.rate - extra) <= EPS * Math.max(1, extra),
      );
      if (spareMaker >= 0 && madeBy.length > 1) {
        madeBy.splice(spareMaker, 1);
        written.leftovers.push({ item, rate: extra });
        extra = 0;
      }
    }
    let sink: number | undefined;
    if (extra > EPS) {
      const near = madeBy.find((m) => m.kind === 'group') as { g: Group } | undefined;
      const p = near ? at(near.g.index!) : { x: left, y: bottom + 200 };
      sink = data.push({ Name: SINK, X: p.x + 150, Y: p.y + 110, Parent: o, Inputs: [[]] }) - 1;
      takenBy.push({ kind: 'sink', rate: extra });
      newSinks.set(sink, extra / SINK_RATE);
      written.sinks++;
      written.sunk.push({ item, rate: extra });
    }
    // An output port nothing outside takes from takes any amount, so Modeler balances nothing on its belt.
    // A feed into it from links that reach other belts would leave those unbalanced too: it comes in
    // through a Splurger whose Max is its amount.
    if (takenBy.length > 1 || madeBy.some((m) => m.kind === 'tap'))
      for (const t of takenBy) {
        if (
          t.kind !== 'inject' ||
          t.j.into?.kind !== 'outPort' ||
          !t.j.takers.some((e) => e.kind === 'outPort' && !e.fed)
        )
          continue;
        const m =
          data.push({ Name: SPLURGER, X: left - 300, Y: bottom + 200, Parent: o, Inputs: [[]] }) -
          1;
        data[m]!.Max = countText(t.rate, MAX_TOL);
        meters.set(m, t.rate);
        metered.set(t, m);
        linkInto(t.j, [m, 0]);
        written.splurgers++;
      }
    const refs = madeBy.map((m) => refOf(m, item));
    const sinkTaker = (t: Taker) =>
      t.kind === 'sink' && sink !== undefined ? { kind: 'hub' as const, index: sink } : t;
    if (madeBy.length > 1 && takenBy.length > 1) {
      const points = [
        ...madeBy.flatMap((m) => (m.kind === 'group' ? [at(m.g.index!)] : [])),
        ...takenBy.flatMap((t) => (t.kind === 'group' ? [at(t.g.index!)] : [])),
      ];
      const hub =
        data.push({
          Name: SPLURGER,
          X: Math.round(points.reduce((s, p) => s + p.x, 0) / Math.max(1, points.length)) + 40,
          Y: Math.round(points.reduce((s, p) => s + p.y, 0) / Math.max(1, points.length)) + 40,
          Parent: o,
          Inputs: [refs],
        }) - 1;
      written.splurgers++;
      for (const t of takenBy) link(sinkTaker(t), item, [hub, 0]);
    } else for (const t of takenBy) for (const ref of refs) link(sinkTaker(t), item, ref);
  }
  for (const id of planned.leftOpen) {
    const s = shapeOf.get(id)!;
    const rate = planned.supply.get(id) ?? 0;
    if (s.junction.item !== undefined && rate > EPS)
      written.leftOpen.push({ item: s.junction.item, rate });
  }

  // Max: the fewest counts that, with every balance and Max in the save, fix every machine here.
  for (const g of groups) value.set(g.index!, g.usage.machines);
  for (const [i, v] of newSinks) value.set(i, v);
  for (const [i, v] of meters) value.set(i, v);
  const fresh = new Set(groups.map((g) => g.index!));
  const changedSet = new Set(changed.map((c) => c.i));
  const rank = (i: number) => (fresh.has(i) ? 0 : newSinks.has(i) ? 1 : changedSet.has(i) ? 2 : 3);
  const mine = [...fresh, ...newSinks.keys(), ...network.machines.map((m) => m.node)];
  const system = systemOf(out, live, names);
  const ports = systemOf(out, live, names, o);
  const lo = live.nodes.find((n) => n.i === o);
  // Each port carries today's flow, an input port more only where the plan raises it.
  const portFlow = new Map<number, Q>();
  const raised = new Set(planned.portImports.map((p) => p.k));
  (lo?.in ?? []).forEach((c, k) => {
    const x = fromText(c.flow);
    if (x && !raised.has(k)) portFlow.set(portKey('in', k), x);
  });
  (lo?.out ?? []).forEach((c, k) => {
    const x = fromText(c.flow);
    if (x) portFlow.set(portKey('out', k), x);
  });
  // A port the parent links that shows "?" today stays "?": fixing it would change the parent's numbers.
  const unknownPorts = [
    ...(lo?.in ?? []).flatMap((c, k) => (c.links > 0 && c.flow === null ? [portKey('in', k)] : [])),
    ...(lo?.out ?? []).flatMap((c, k) =>
      c.links > 0 && c.flow === null ? [portKey('out', k)] : [],
    ),
  ];
  // A machine here whose Max Modeler drops today (it disagrees with the links) runs at its count instead.
  const dormant = network.machines.flatMap((m) => {
    const max = maxValue(save.Data[m.node]!.Max);
    return max !== undefined &&
      m.count !== undefined &&
      Math.abs(max - m.count) > ZERO_COUNT * Math.max(1, m.count)
      ? [m.node]
      : [];
  });
  const {
    pins,
    left: unpinned,
    woken,
  } = pinsFor(
    system,
    mine,
    rank,
    { rows: ports.rows, maxed: ports.maxed, known: [...portFlow.keys()], free: unknownPorts },
    dormant,
  );
  // If the plan's links no longer fix such a count, its Max would take over: it gets the plan's count.
  for (const i of woken) if (!value.has(i)) value.set(i, machineOf.get(i)!.count!);
  const loose = new Set(unpinned);
  // Every Max here, worked out exactly the way Modeler will (see exact.ts).
  // An AWESOME Sink here without a Max takes whatever comes, and the plan may send it more.
  const sinksHere = data.flatMap((n, i) =>
    i < save.Data.length && n.Parent === o && n.Name === SINK && n.Max === undefined ? [i] : [],
  );
  const vary = new Set(
    [...fresh, ...newSinks.keys(), ...meters.keys(), ...changedSet, ...sinksHere, ...woken].filter(
      (i) => !loose.has(i),
    ),
  );
  const holders = [
    ...new Set([
      ...meters.keys(),
      ...changed.map((c) => c.i).filter((i) => data[i]!.Max !== undefined),
      ...woken,
      ...pins,
    ]),
  ];
  // The Outpost's ports carry exactly today's flows (inputs the plan raises aside).
  const portRow = (side: 'in' | 'out', k: number) => {
    const row = ports.rowAt(`${o}:${side === 'in' ? 'ip' : 'op'}:${k}`);
    return row && portFlow.has(portKey(side, k)) ? [row] : [];
  };
  const portRows = [
    ...(lo?.in ?? []).flatMap((_, k) => portRow('in', k)),
    ...(lo?.out ?? []).flatMap((_, k) => portRow('out', k)),
  ];
  // A Max as Modeler will read it: a sink's is a flow per minute (count × 60).
  const maxOf = (i: number, exact: ReadonlyMap<number, Q>) => {
    const count = exact.get(i) ?? fromNumber(value.get(i) ?? machineOf.get(i)?.count ?? 0, MAX_TOL);
    return maxText(data[i]!.Name === SINK ? mul(count, q(BigInt(SINK_RATE))) : count);
  };
  // Modeler reads each number of a Max as a 64-bit integer. A Max that the others fix and that
  // doesn't fit is set first instead, so that another one takes up the difference.
  let order = holders;
  let exact = exactCounts(system.rows, live, vary, value, order, portRows, portFlow);
  for (let round = 0; round < 4; round++) {
    const wide = order.filter((i) => maxOf(i, exact) === undefined);
    if (!wide.length) break;
    order = [...wide, ...order.filter((i) => !wide.includes(i))];
    exact = exactCounts(system.rows, live, vary, value, order, portRows, portFlow);
  }
  const wide = order.find((i) => maxOf(i, exact) === undefined);
  if (wide !== undefined)
    throw new Error(`The Max of ${label(data[wide]!)} would be too long a fraction for Modeler.`);
  for (const [i, x] of exact) {
    const planned = value.get(i);
    if (
      planned !== undefined &&
      vary.has(i) &&
      Math.abs(toNumber(x) - planned) > DRIFT * Math.max(1, Math.abs(planned)) &&
      !process.env.OPTIMAL_SOLVE_NO_DRIFT
    )
      throw new Error(
        `Writing the plan moved ${label(data[i]!)} from ${planned} to ${toNumber(x)}: the plan doesn't fit Modeler's balances`,
      );
  }
  for (const i of holders) data[i]!.Max = maxOf(i, exact)!;

  for (const g of groups) {
    const n = data[g.index!]!;
    if (n.Inputs && !Array.isArray(n.Inputs) && Object.keys(n.Inputs).length === 0) delete n.Inputs;
  }
  // What Modeler will show: the exact counts where the plan changes something, else the plan's.
  const shown = (i: number, planned: number | undefined) => {
    const x = exact.get(i);
    return x && vary.has(i) ? toNumber(x) : planned;
  };
  const expect: Written['expect'] = [
    ...network.machines.flatMap((m) => {
      if (loose.has(m.node)) return [];
      const count = shown(m.node, value.get(m.node) ?? m.count);
      return count === undefined ? [] : [{ i: m.node, count, name: m.name }];
    }),
    ...groups.map((g) => ({
      i: g.index!,
      count: shown(g.index!, g.usage.machines)!,
      name: label(data[g.index!]!),
    })),
  ];
  const needs = prep.shapes.filter(
    (s) => s.need && s.junction.item !== undefined && s.taken > EPS,
  ).length;
  return {
    ...written,
    save: out,
    groups,
    expect,
    changed,
    filled: filled.size,
    needs,
    pins: pins.length,
    unpinned,
  };
}

/**
 * Modeler's Manual calculator over the whole save, as rows: one per linked
 * belt that nothing free sits on (Storage Containers, open Splurger ends and
 * open Outpost ports bring or take any amount), over node counts, and one per
 * Max. Belts run through Splurgers and Priority Splitters, and through every
 * Outpost's ports into it.
 */
export function systemOf(
  save: Save,
  live: Live,
  names: Names,
  cut?: number,
): {
  rows: Map<number, number>[];
  maxed: number[];
  rowAt: (conn: string) => Map<number, number> | undefined;
} {
  const data = save.Data;
  const shapes = shapesOf(save, live, names);
  const parent = new Map<string, string>();
  const find = (a: string): string => {
    let r = a;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    let x = a;
    while (x !== r) {
      const next = parent.get(x)!;
      parent.set(x, r);
      x = next;
    }
    return r;
  };
  const union = (a: string, b: string) => {
    for (const c of [a, b]) if (!parent.has(c)) parent.set(c, c);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };
  const linked = new Set<string>();
  const slot = (i: number, second: unknown, part: string | null | undefined, out: boolean) => {
    if (typeof second === 'number') return second;
    const list = (out ? shapes.outs(i) : shapes.ins(i)).map((c) => c.part);
    const p = typeof second === 'string' ? second : part;
    return Math.max(0, p ? list.indexOf(p) : 0);
  };
  const read = (
    refs: unknown,
    owner: number | undefined,
    to: string,
    part: string | null | undefined,
  ) => {
    if (!Array.isArray(refs)) return;
    for (const r of refs) {
      const head = Array.isArray(r) ? r.filter((x) => !Array.isArray(x)) : [r];
      const [from, second] = head;
      if (typeof from !== 'number' || !data[from]) continue;
      // A ref names a sibling's output, or the enclosing Outpost's input port.
      const src =
        from === owner
          ? `${from}:ip:${slot(from, second, part, false)}`
          : `${from}:out:${slot(from, second, part, true)}`;
      union(src, to);
      linked.add(src);
      linked.add(to);
    }
  };
  data.forEach((n, t) => {
    const ins = shapes.ins(t);
    if (Array.isArray(n.Inputs))
      n.Inputs.forEach((refs, k) => read(refs, n.Parent, `${t}:in:${k}`, ins[k]?.part));
    else if (n.Inputs)
      for (const [part, refs] of Object.entries(n.Inputs))
        read(refs, n.Parent, `${t}:in:${Math.max(0, ins.map((c) => c.part).indexOf(part))}`, part);
    if (n.Name === OUTPOST)
      (n.InteriorInputs ?? []).forEach((refs, k) =>
        read(refs, t, `${t}:op:${k}`, shapes.outs(t)[k]?.part),
      );
  });
  // Through Outpost ports and pass-through nodes; open ends of those make a belt free.
  const free = new Set<string>();
  const portTerms: [string, number, number][] = [];
  const counted: { t: number; from: string | undefined; to: string | undefined }[] = [];
  data.forEach((n, t) => {
    const ins = shapes.ins(t);
    const outs = shapes.outs(t);
    if (n.Name === OUTPOST && t === cut) {
      // This Outpost's ports aren't joined to the outside: each carries its own flow, an unknown.
      const portsIn = Math.max(ins.length, Array.isArray(n.Inputs) ? n.Inputs.length : 0);
      const portsOut = Math.max(outs.length, n.InteriorInputs?.length ?? 0);
      for (let k = 0; k < portsIn; k++) portTerms.push([`${t}:ip:${k}`, portKey('in', k), 1]);
      for (let k = 0; k < portsOut; k++) portTerms.push([`${t}:op:${k}`, portKey('out', k), -1]);
    } else if (n.Name === OUTPOST) {
      // Ports the writer added aren't in Modeler's numbers yet: count them from the save.
      const portsIn = Math.max(ins.length, Array.isArray(n.Inputs) ? n.Inputs.length : 0);
      const portsOut = Math.max(outs.length, n.InteriorInputs?.length ?? 0);
      Array.from({ length: portsIn }).forEach((_, k) => {
        const a = `${t}:in:${k}`;
        const b = `${t}:ip:${k}`;
        if (linked.has(a) && linked.has(b)) union(a, b);
        else if (linked.has(a)) free.add(a);
        else if (linked.has(b)) free.add(b);
      });
      Array.from({ length: portsOut }).forEach((_, k) => {
        const a = `${t}:op:${k}`;
        const b = `${t}:out:${k}`;
        if (linked.has(a) && linked.has(b)) union(a, b);
        else if (linked.has(a)) free.add(a);
        else if (linked.has(b)) free.add(b);
      });
    } else if (n.Name === SPLURGER || n.Name === PRIORITY) {
      // Linked inputs balance linked outputs; an unlinked end on a linked side carries nothing.
      // A side with no link at all brings or takes any amount, so the belt is free.
      const inConns = ins.map((_, k) => `${t}:in:${k}`).filter((c) => linked.has(c));
      const outConns = outs.map((_, k) => `${t}:out:${k}`).filter((c) => linked.has(c));
      if (maxValue(n.Max) !== undefined) {
        // With a Max, what goes through is a count of its own: taken from the inputs' belt, given to the outputs'.
        for (const c of inConns) union(inConns[0]!, c);
        for (const c of outConns) union(outConns[0]!, c);
        counted.push({ t, from: inConns[0], to: outConns[0] });
      } else {
        const on = [...inConns, ...outConns];
        for (const c of on) union(on[0]!, c);
        if (on.length && (!inConns.length || !outConns.length)) free.add(on[0]!);
      }
    } else if (n.Name === STORE) {
      for (const c of [
        ...ins.map((_, k) => `${t}:in:${k}`),
        ...outs.map((_, k) => `${t}:out:${k}`),
      ])
        if (linked.has(c)) free.add(c);
    }
  });
  const rows = new Map<string, Map<number, number>>();
  const freeRoots = new Set([...free].map(find));
  const add = (conn: string, i: number, c: number) => {
    if (!linked.has(conn)) return;
    const root = find(conn);
    if (freeRoots.has(root)) return;
    let row = rows.get(root);
    if (!row) rows.set(root, (row = new Map()));
    row.set(i, (row.get(i) ?? 0) + c);
  };
  for (const [conn, key, c] of portTerms) add(conn, key, c);
  for (const { t, from, to } of counted) {
    if (from) add(from, t, -1);
    if (to) add(to, t, 1);
  }
  data.forEach((n, t) => {
    if (n.Name === OUTPOST || n.Name === SPLURGER || n.Name === PRIORITY || n.Name === STORE)
      return;
    shapes.ins(t).forEach((c, k) => {
      if (c.rate === undefined) free.add(`${t}:in:${k}`);
      else add(`${t}:in:${k}`, t, -c.rate);
    });
    shapes.outs(t).forEach((c, k) => {
      if (c.rate === undefined) free.add(`${t}:out:${k}`);
      else add(`${t}:out:${k}`, t, c.rate);
    });
  });
  // A connector of unknown rate makes its belt free too (found while adding): drop those rows.
  const late = new Set([...free].map(find));
  const list = [...rows].filter(([root]) => !late.has(root)).map(([, row]) => row);
  const maxed = data.flatMap((n, i) => (maxValue(n.Max) !== undefined ? [i] : []));
  const rowAt = (conn: string) =>
    linked.has(conn) && !late.has(find(conn)) ? rows.get(find(conn)) : undefined;
  return { rows: list, maxed, rowAt };
}

/** The unknown for what a port of the cut Outpost carries (negative, so never a node). */
export const portKey = (side: 'in' | 'out', k: number) => (side === 'in' ? -1 - k : -100001 - k);

/**
 * Exact counts, as Modeler will work them out: its belt balances, with every
 * node the plan leaves alone at today's exact count, every machine the plan
 * stops at 0 at exactly 0, and the Outpost's outputs at today's flows; a Max
 * holder nothing else fixes takes its planned count (as a short fraction), in
 * order. Modeler, which knows only the balances and the Max values, then
 * works out the same numbers.
 */
function exactCounts(
  rows: readonly Map<number, number>[],
  live: Live,
  vary: ReadonlySet<number>,
  planned: ReadonlyMap<number, number>,
  holders: readonly number[],
  portRows: readonly Map<number, number>[],
  portFlow: ReadonlyMap<number, Q>,
): Map<number, Q> {
  const known = new Map<number, Q>();
  for (const n of live.nodes) {
    if (vary.has(n.i)) continue;
    const x = fromText(n.count);
    if (x) known.set(n.i, x);
  }
  const system = eliminator();
  const rates = new Map<number, Q>();
  const rate = (c: number) => {
    let x = rates.get(c);
    if (!x) rates.set(c, (x = fromNumber(c)));
    return x;
  };
  for (const row of rows) {
    const terms = new Map<number, Q>();
    let rhs = ZERO;
    for (const [v, c] of row) {
      const k = known.get(v);
      if (k) rhs = sub(rhs, mul(rate(c), k));
      else terms.set(v, rate(c));
    }
    if (terms.size) system.addEquation({ terms, rhs });
  }
  for (const v of vary)
    if (Math.abs(planned.get(v) ?? 1) <= ZERO_COUNT)
      system.addEquation({ terms: new Map([[v, q(1n)]]), rhs: ZERO });
  // A port the plan keeps at today's flow carries exactly that (an input it raises is left to the counts).
  const liveCount = new Map(live.nodes.map((n) => [n.i, fraction(n.count)]));
  for (const row of portRows) {
    const terms = new Map<number, Q>();
    let rhs = ZERO;
    let gap = 0;
    let scale = 1;
    for (const [v, c] of row) {
      const k = portFlow.get(v) ?? known.get(v);
      const x = k ? toNumber(k) : vary.has(v) ? planned.get(v) : liveCount.get(v);
      gap += c * (x ?? NaN);
      scale = Math.max(scale, Math.abs(c * (x ?? 0)));
      if (k) rhs = sub(rhs, mul(rate(c), k));
      else terms.set(v, rate(c));
    }
    if (terms.size && Math.abs(gap) <= 1e-6 * scale) system.addEquation({ terms, rhs });
  }
  for (const h of holders) {
    if (system.values().has(h)) continue;
    const x = planned.get(h);
    if (x !== undefined)
      system.addEquation({ terms: new Map([[h, q(1n)]]), rhs: fromNumber(x, MAX_TOL) });
  }
  return system.values();
}

const LONG = 2n ** 63n - 1n;

/** `x` as Modeler reads a Max ("n/d" or "w n/d", each number a 64-bit integer); undefined when it can't be. */
export function maxText(x: Q): string | undefined {
  if (x.d > LONG) return undefined;
  const neg = x.n < 0n;
  const n = neg ? -x.n : x.n;
  if (n <= LONG) return text(x);
  const w = n / x.d;
  return !neg && w <= LONG ? `${w} ${n % x.d}/${x.d}` : undefined;
}

/** Forward elimination in floating point: `reduce` takes a row down to what the basis doesn't already fix. */
function span() {
  const basis = new Map<number, Map<number, number>>();
  const reduce = (row: Map<number, number>): Map<number, number> => {
    const r = new Map(row);
    let scale = Math.max(...[...r.values()].map(Math.abs));
    for (;;) {
      let hit: number | undefined;
      for (const v of r.keys())
        if (basis.has(v)) {
          hit = v;
          break;
        }
      if (hit === undefined) break;
      const b = basis.get(hit)!;
      const f = r.get(hit)! / b.get(hit)!;
      for (const [v, x] of b) {
        const y = (r.get(v) ?? 0) - f * x;
        scale = Math.max(scale, Math.abs(y));
        r.set(v, y);
      }
      r.delete(hit);
      for (const [v, x] of r) if (Math.abs(x) <= PIN_TOL * scale) r.delete(v);
    }
    return r;
  };
  /** Adds a reduced row; false when it adds nothing. */
  const commit = (r: Map<number, number>): boolean => {
    let pivot: number | undefined;
    for (const [v, x] of r)
      if (pivot === undefined || Math.abs(x) > Math.abs(r.get(pivot)!)) pivot = v;
    if (pivot === undefined) return false;
    basis.set(pivot, r);
    return true;
  };
  return { reduce, add: (row: Map<number, number>) => commit(reduce(row)), commit };
}

/** True when two rows are multiples of each other. */
function parallel(a: Map<number, number>, b: Map<number, number>): boolean {
  if (a.size !== b.size) return false;
  let f: number | undefined;
  for (const [v, x] of a) {
    const y = b.get(v);
    if (y === undefined) return false;
    f ??= x / y;
    if (Math.abs(x - f * y) > PIN_TOL * Math.max(Math.abs(x), Math.abs(f * y))) return false;
  }
  return true;
}

/**
 * Modeler's Manual calculator balances every linked belt and fixes a count
 * where a node has a Max. With those, this picks the fewest more counts that
 * fix all of `unknowns`: forward elimination over the rows, then pins in rank
 * order wherever one is still free.
 *
 * `guard` keeps open what Modeler can't work out today: a pin that would fix
 * one of its `free` unknowns (an Outpost port showing "?" that the parent
 * links) is left out, and that node is returned in `left` instead.
 * `woken` are the `dormant` nodes (a Max Modeler drops today because the links
 * fix another count) that the links no longer fix: their Max counts again.
 */
export function pinsFor(
  system: { rows: readonly Map<number, number>[]; maxed: readonly number[] },
  unknowns: readonly number[],
  rank: (i: number) => number,
  guard?: {
    rows: readonly Map<number, number>[];
    maxed: readonly number[];
    known: readonly number[];
    free: readonly number[];
  },
  dormant: readonly number[] = [],
): { pins: number[]; left: number[]; woken: number[] } {
  const whole = span();
  for (const row of system.rows) whole.add(row);
  // A Max that disagrees with the links today is dropped; one whose node the links no longer fix counts again.
  const woken = dormant.filter((i) => whole.reduce(new Map([[i, 1]])).size > 0);
  for (const i of system.maxed) whole.add(new Map([[i, 1]]));
  const cut = guard && guard.free.length ? span() : undefined;
  if (cut && guard) {
    for (const row of guard.rows) cut.add(row);
    for (const i of [...guard.maxed, ...guard.known]) cut.add(new Map([[i, 1]]));
  }
  const pins: number[] = [];
  const left: number[] = [];
  for (const i of [...new Set(unknowns)].sort((a, b) => rank(a) - rank(b) || a - b)) {
    const r = whole.reduce(new Map([[i, 1]]));
    if (r.size === 0) continue;
    if (cut && guard) {
      const c = cut.reduce(new Map([[i, 1]]));
      if (c.size && guard.free.some((w) => parallel(cut.reduce(new Map([[w, 1]])), c))) {
        left.push(i);
        continue;
      }
      cut.commit(c);
    }
    whole.commit(r);
    pins.push(i);
  }
  return { pins: pins.sort((a, b) => a - b), left, woken };
}
