/**
 * Lays out an Outpost with ELK's layered layout, the way Modeler draws it:
 * inputs on a node's left edge, outputs on its right, the Outpost's ports at
 * the left and right of the screen. Either everything inside it again
 * (variant B) or only the new machines, as one block beside the others (A).
 *
 * Each line between neighbouring columns gets its own vertical lane: one bend
 * point, which is also where Modeler shows its rate. Without it Modeler turns
 * every line halfway between its two machines, so lines between two columns
 * run on top of each other. Old bend points of lines whose machines move are
 * cleared, since the machines they were drawn around have moved.
 *
 * A long chain wraps into rows only when unwrapped it would need much more
 * zoom-out to show whole. ELK runs with a fixed seed, so the same Outpost
 * always gets the same layout.
 */
import ELK from 'elkjs/lib/elk.bundled.js';
import type { ElkExtendedEdge, ElkNode, ElkPort } from 'elkjs/lib/elk-api';
import type { RawNode, Save } from './outpost';

export interface Connectors {
  ins: number;
  outs: number;
}

export interface LayoutOptions {
  /** Connector counts of a node inside the Outpost, in Modeler's order. */
  connectors: (i: number) => Connectors;
  /** Which connector of node `i` carries `part`. */
  slotOf: (i: number, part: string, out: boolean) => number;
  /** Modeler's canvas, in pixels. */
  window: { width: number; height: number };
  /**
   * `all` (variant B, the default) lays out every node inside the Outpost again.
   * `beside` (variant A) leaves the nodes not in `fresh` where they are, with
   * their bend points, and puts the `fresh` ones in one block beside them.
   */
  mode?: 'all' | 'beside';
  /** The nodes the plan added. */
  fresh?: ReadonlySet<number>;
  /** Nodes that go in the last column, with the output ports (the leftover Splurgers). */
  last?: ReadonlySet<number>;
}

/** A line inside the Outpost: from output `fromSlot` of `from` (input port `fromSlot` when from = -1) into input `toSlot` of `to` (output port `toSlot` when to = -1). */
interface Line {
  from: number;
  fromSlot: number;
  to: number;
  toSlot: number;
  /** Where the ref sits, to set its bend point. */
  list: unknown[];
  i: number;
}

/** Node size in Modeler's units (measured: 94 wide, 87 tall with two rows of connectors). */
const WIDTH = 94;
const heightOf = (c: Connectors) => 65 + 11 * Math.max(2, c.ins, c.outs);
/** A nested Outpost shows its title above the box; give it room. */
const TITLE_CHAR = 8;
const ROW = 22;
/** How far Modeler's line runs straight out of a connector before it turns. */
const STUB = 30;
const GRID = 10;
const LABEL_H = 26;
const LABEL_W = 90;
/** A wrapped layout is used only when it shows this much bigger than the unwrapped one. */
const WRAP_GAIN = 1 / 0.75;

const ELK_OPTIONS: Record<string, string> = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.randomSeed': '1',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.portConstraints': 'FIXED_POS',
  // Room between columns for Modeler's connector labels, the lanes and their rate labels.
  'elk.spacing.nodeNode': '50',
  'elk.layered.spacing.nodeNodeBetweenLayers': '200',
  'elk.spacing.edgeNode': '24',
  'elk.spacing.edgeEdge': '16',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '16',
  'elk.layered.spacing.edgeNodeBetweenLayers': '40',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.layered.thoroughness': '7',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.padding': '[top=0,left=0,bottom=0,right=0]',
};

/** The parts of a ref without its bend points: the node it names, then its part or slot. */
function refHead(r: unknown): unknown[] {
  return Array.isArray(r) ? r.filter((x) => !Array.isArray(x)) : [r];
}

function linesOf(
  data: RawNode[],
  o: number,
  inside: ReadonlySet<number>,
  opt: LayoutOptions,
): Line[] {
  const lines: Line[] = [];
  const read = (list: unknown[], to: number, toSlot: number) =>
    list.forEach((r, i) => {
      const [from, second] = refHead(r);
      if (typeof from !== 'number') return;
      if (from === o) {
        lines.push({
          from: -1,
          fromSlot: typeof second === 'number' ? second : 0,
          to,
          toSlot,
          list,
          i,
        });
        return;
      }
      if (!inside.has(from)) return;
      const slot =
        typeof second === 'number'
          ? second
          : typeof second === 'string'
            ? opt.slotOf(from, second, true)
            : 0;
      const outs = Math.max(1, opt.connectors(from).outs);
      lines.push({ from, fromSlot: Math.min(Math.max(0, slot), outs - 1), to, toSlot, list, i });
    });
  for (const t of inside) {
    const ins = data[t]!.Inputs;
    if (Array.isArray(ins)) ins.forEach((refs, k) => Array.isArray(refs) && read(refs, t, k));
    else if (ins)
      for (const [part, refs] of Object.entries(ins))
        if (Array.isArray(refs)) read(refs, t, Math.max(0, opt.slotOf(t, part, false)));
  }
  (data[o]!.InteriorInputs ?? []).forEach((refs, k) => Array.isArray(refs) && read(refs, -1, k));
  return lines;
}

/** Sets a ref's bend points, keeping what it names; none clears them. */
function setBends(line: Line, bends: [number, number][]) {
  const head = refHead(line.list[line.i]);
  // `[i, bends]` keeps a plain ref's meaning; a recipe node's ref must not get a slot number.
  line.list[line.i] = bends.length ? [...head, bends] : head.length === 1 ? head[0] : head;
}

interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Room left between the block of new machines and the others, in Modeler's units. */
const BESIDE_GAP = 240;
/** The block goes under the others only when the Outpost then shows this much bigger. */
const BELOW_GAIN = 1.1;

/** Where the block of new machines goes, against the others. */
type Place = 'left' | 'right' | 'below';

interface Used {
  line: Line;
  src: string;
  dst: string;
  srcSlot: number;
  dstSlot: number;
}

/**
 * Lays out Outpost `o` in place: moves the nodes (X, Y are a node's centre),
 * sets the lanes, and centres the Outpost's view on the result, zooming out
 * only if it doesn't fit at the zoom it had.
 */
export async function layoutOutpost(
  save: Save,
  o: number,
  opt: LayoutOptions,
): Promise<{ moved: number; lanes: number }> {
  const data = save.Data;
  const inside: number[] = [];
  data.forEach((n, i) => n.Parent === o && inside.push(i));
  if (inside.length === 0) return { moved: 0, lanes: 0 };
  const fresh = opt.fresh ?? new Set<number>();
  const beside =
    opt.mode === 'beside' && inside.some((i) => !fresh.has(i)) && inside.some((i) => fresh.has(i));
  const moving = new Set(beside ? inside.filter((i) => fresh.has(i)) : inside);
  const lines = linesOf(data, o, new Set(inside), opt);
  const moves = (l: Line) => (l.from >= 0 && moving.has(l.from)) || (l.to >= 0 && moving.has(l.to));
  for (const l of lines) if (moves(l)) setBends(l, []);
  // Machines with no line at all (a batch of parts) go in rows of their own, below the rest, in the order they were added.
  const linked = new Set<number>();
  for (const l of lines) for (const i of [l.from, l.to]) if (i >= 0) linked.add(i);
  const loose = [...moving].filter((i) => !linked.has(i)).sort((a, b) => a - b);
  for (const i of loose) moving.delete(i);

  const sizeOf = (i: number) => {
    const title = typeof data[i]!.Title === 'string' ? (data[i]!.Title as string) : '';
    return { w: Math.max(WIDTH, title.length * TITLE_CHAR), h: heightOf(opt.connectors(i)) };
  };
  /** Where connector `k` of a side with `n` connectors sits, from the node's centre. */
  const slotY = (n: number, k: number) => (k - (n - 1) / 2) * ROW;

  // Which way the block faces beside the others: on the left when it mostly feeds them, on the right when it mostly takes from them.
  const feeds = lines.filter(
    (l) => l.from >= 0 && moving.has(l.from) && l.to >= 0 && !moving.has(l.to),
  ).length;
  const takes = lines.filter(
    (l) => l.from >= 0 && !moving.has(l.from) && l.to >= 0 && moving.has(l.to),
  ).length;
  const facing: Place = feeds >= takes ? 'left' : 'right';
  const size = new Map<number, { w: number; h: number }>();
  for (const i of moving) size.set(i, sizeOf(i));
  const elk = new ELK();
  const zoom = Number(data[o]!.Zoom) || 1;
  const fixedBox = beside
    ? boxOf(
        inside
          .filter((i) => !moving.has(i))
          .map((i) => ({ x: data[i]!.X, y: data[i]!.Y, ...sizeOf(i) })),
      )
    : undefined;
  const snap = (v: number) => Math.round(v / GRID) * GRID;
  /** How big the whole Outpost shows when it fills the window (Modeler's zoom). */
  const fitOf = (w: number, h: number) =>
    Math.min((opt.window.width * 0.95) / w, (opt.window.height * 0.92) / h);

  /** ELK's layout of the moving nodes, placed `place` (beside or below the others when only the new ones move). */
  const arrange = async (place: Place) => {
    // ELK's graph: the moving nodes, the lines among them, and an anchor for each place a line leaves them.
    // Lines to fixed nodes on the far side of the block are left out: ELK can't route them, Modeler draws them.
    const portId = (node: string, side: 'in' | 'out', k: number) => `${node}.${side}${k}`;
    const children: ElkNode[] = [];
    const addNode = (id: string, c: Connectors, w: number, h: number, layer?: 'FIRST' | 'LAST') => {
      const ports: ElkPort[] = [];
      const y = (n: number, k: number) => h / 2 + slotY(n, k);
      for (let k = 0; k < c.ins; k++)
        ports.push({
          id: portId(id, 'in', k),
          x: 0,
          y: y(c.ins, k),
          width: 1,
          height: 1,
          layoutOptions: { 'elk.port.side': 'WEST' },
        });
      for (let k = 0; k < c.outs; k++)
        ports.push({
          id: portId(id, 'out', k),
          x: w - 1,
          y: y(c.outs, k),
          width: 1,
          height: 1,
          layoutOptions: { 'elk.port.side': 'EAST' },
        });
      children.push({
        id,
        width: w,
        height: h,
        ports,
        layoutOptions: layer ? { 'elk.layered.layering.layerConstraint': layer } : {},
      });
    };
    const used: Used[] = [];
    const anchorAt = new Map<string, { x: number; y: number }>();
    for (const l of lines) {
      const fromMoving = l.from >= 0 && moving.has(l.from);
      const toMoving = l.to >= 0 && moving.has(l.to);
      if (!fromMoving && !toMoving) continue;
      let src: string;
      let srcSlot = l.fromSlot;
      if (l.from < 0) src = `ip${l.fromSlot}`;
      else if (fromMoving) src = `n${l.from}`;
      else if (place !== 'left') {
        src = `a${l.from}.${l.fromSlot}`;
        const s = sizeOf(l.from);
        anchorAt.set(src, {
          x: data[l.from]!.X + s.w / 2,
          y: data[l.from]!.Y + slotY(opt.connectors(l.from).outs, l.fromSlot),
        });
      } else continue;
      let dst: string;
      let dstSlot = l.toSlot;
      if (l.to < 0) dst = `op${l.toSlot}`;
      else if (toMoving) dst = `n${l.to}`;
      else if (place !== 'right') {
        dst = `b${l.to}.${l.toSlot}`;
        const s = sizeOf(l.to);
        anchorAt.set(dst, {
          x: data[l.to]!.X - s.w / 2,
          y: data[l.to]!.Y + slotY(opt.connectors(l.to).ins, l.toSlot),
        });
      } else continue;
      if (!src.startsWith('n')) srcSlot = 0;
      if (!dst.startsWith('n')) dstSlot = 0;
      used.push({ line: l, src, dst, srcSlot, dstSlot });
    }
    // Anchors first, in the first and last column: the Outpost's ports in port order above the fixed nodes' connectors, top to bottom.
    const order = (id: string) =>
      id.startsWith('ip') || id.startsWith('op') ? -1e9 + Number(id.slice(2)) : anchorAt.get(id)!.y;
    const anchors = (first: boolean) =>
      [
        ...new Set(used.map((u) => (first ? u.src : u.dst)).filter((id) => !id.startsWith('n'))),
      ].sort((a, b) => order(a) - order(b) || (a < b ? -1 : 1));
    for (const id of anchors(true)) addNode(id, { ins: 0, outs: 1 }, 10, 10, 'FIRST');
    for (const id of anchors(false)) addNode(id, { ins: 1, outs: 0 }, 10, 10, 'LAST');
    // Then the nodes, top to bottom as they are now, so ties keep today's order.
    const byY = (a: number, b: number) =>
      data[a]!.Y - data[b]!.Y || data[a]!.X - data[b]!.X || a - b;
    for (const i of [...moving].sort(byY))
      addNode(
        `n${i}`,
        opt.connectors(i),
        size.get(i)!.w,
        size.get(i)!.h,
        opt.last?.has(i) ? 'LAST' : undefined,
      );
    const edges: ElkExtendedEdge[] = used.map((u, n) => ({
      id: `e${n}`,
      sources: [portId(u.src, 'out', u.srcSlot)],
      targets: [portId(u.dst, 'in', u.dstSlot)],
    }));
    const layout = (extra: Record<string, string>) =>
      elk.layout({
        id: 'root',
        layoutOptions: {
          ...ELK_OPTIONS,
          // ELK lays out unlinked groups of machines apart, each with its own last column; the leftovers need one shared column.
          ...(opt.last?.size ? { 'elk.separateConnectedComponents': 'false' } : {}),
          ...extra,
        },
        children: structuredClone(children),
        edges: structuredClone(edges),
      });
    const placedOf = (out: ElkNode) => {
      const placed = new Map<number, Placed>();
      for (const c of out.children ?? []) {
        if (!c.id.startsWith('n')) continue;
        const i = Number(c.id.slice(1));
        const s = size.get(i)!;
        placed.set(i, { x: (c.x ?? 0) + s.w / 2, y: (c.y ?? 0) + s.h / 2, ...s });
      }
      return placed;
    };
    /** Where the block goes, and how big the whole Outpost then shows. */
    const shift = (placed: Map<number, Placed>) => {
      const block = boxOf([...placed.values()]);
      let dx: number;
      let dy: number;
      if (fixedBox && place === 'below') {
        // Under the others, centred on them.
        dx = snap((fixedBox.x0 + fixedBox.x1) / 2 - (block.x0 + block.x1) / 2);
        dy = snap(fixedBox.y1 + BESIDE_GAP - block.y0);
      } else if (fixedBox) {
        // Beside the others, level with the fixed connectors its lines go to (or their middle).
        dx = snap(
          place === 'left'
            ? fixedBox.x0 - BESIDE_GAP - block.x1
            : fixedBox.x1 + BESIDE_GAP - block.x0,
        );
        const ys = [...anchorAt.values()].map((a) => a.y);
        const centre = ys.length
          ? ys.reduce((a, b) => a + b, 0) / ys.length
          : (fixedBox.y0 + fixedBox.y1) / 2;
        dy = snap(centre - (block.y0 + block.y1) / 2);
      } else {
        // Keep the Outpost where it was: the new layout's centre on the old one's.
        const oldX = inside.map((i) => data[i]!.X);
        const oldY = inside.map((i) => data[i]!.Y);
        dx = snap((Math.min(...oldX) + Math.max(...oldX)) / 2 - (block.x0 + block.x1) / 2);
        dy = snap((Math.min(...oldY) + Math.max(...oldY)) / 2 - (block.y0 + block.y1) / 2);
      }
      const moved = { x0: block.x0 + dx, x1: block.x1 + dx, y0: block.y0 + dy, y1: block.y1 + dy };
      const all = fixedBox
        ? {
            x0: Math.min(moved.x0, fixedBox.x0),
            x1: Math.max(moved.x1, fixedBox.x1),
            y0: Math.min(moved.y0, fixedBox.y0),
            y1: Math.max(moved.y1, fixedBox.y1),
          }
        : moved;
      return { dx, dy, fit: fitOf(all.x1 - all.x0, all.y1 - all.y0) };
    };
    let out = await layout({});
    let placed = placedOf(out);
    let at = shift(placed);
    if (place !== 'below' && at.fit < zoom) {
      const wrapped = await layout({
        'elk.layered.wrapping.strategy': 'MULTI_EDGE',
        'elk.aspectRatio': String(opt.window.width / opt.window.height),
      });
      const wrappedPlaced = placedOf(wrapped);
      const wrappedAt = shift(wrappedPlaced);
      if (Math.min(zoom, wrappedAt.fit) > at.fit * WRAP_GAIN)
        [out, placed, at] = [wrapped, wrappedPlaced, wrappedAt];
    }
    return { out, used, anchorAt, placed, ...at };
  };

  // Beside the others, or under them when that shows the whole Outpost clearly bigger (a wide Outpost).
  let best = moving.size ? await arrange(beside ? facing : 'left') : undefined;
  if (best && beside) {
    const below = await arrange('below');
    if (below.fit > best.fit * BELOW_GAIN) best = below;
  }
  for (const [i, p] of best?.placed ?? []) {
    data[i]!.X = snap(p.x + best!.dx);
    data[i]!.Y = snap(p.y + best!.dy);
  }
  if (loose.length) placeLoose(data, inside, loose, sizeOf, fitOf);
  // The view: centred on everything, at the zoom it had unless the Outpost needs less to show whole.
  const all = boxOf(inside.map((i) => ({ x: data[i]!.X, y: data[i]!.Y, ...sizeOf(i) })));
  const view = data[o]!;
  view.Zoom = Math.min(
    zoom,
    (opt.window.width * 0.95) / (all.x1 - all.x0),
    (opt.window.height * 0.92) / (all.y1 - all.y0),
  );
  view.PanX = -snap((all.x0 + all.x1) / 2);
  view.PanY = -snap((all.y0 + all.y1) / 2);

  if (!best) return { moved: loose.length, lanes: 0 };
  const { out, used, anchorAt, placed, dx } = best;
  // Lanes: ELK's route between neighbouring columns turns twice on one vertical run; one bend point there gives Modeler the same lane.
  // A line to a fixed node keeps ELK's run next to the block; its ends are where the fixed connector really is.
  const end = (id: string, slot: number, out: boolean): { x: number; y: number } | undefined => {
    if (id.startsWith('n')) {
      const i = Number(id.slice(1));
      const c = opt.connectors(i);
      const s = size.get(i)!;
      return {
        x: data[i]!.X + (out ? s.w / 2 : -s.w / 2),
        y: data[i]!.Y + slotY(out ? c.outs : c.ins, slot),
      };
    }
    if (id.startsWith('a') || id.startsWith('b')) return anchorAt.get(id);
    return undefined;
  };
  const bent: { x: number; y0: number; y1: number; line: Line }[] = [];
  for (const e of out.edges ?? []) {
    const u = used[Number(e.id.slice(1))]!;
    const s = e.sections?.[0];
    const bends = s?.bendPoints ?? [];
    if (!s || bends.length !== 2 || bends[0]!.x !== bends[1]!.x) continue;
    const a = end(u.src, u.line.fromSlot, true);
    const b = end(u.dst, u.line.toSlot, false);
    if (!a || !b) continue;
    const x = bends[0]!.x + dx;
    if (x - a.x < STUB || b.x - x < STUB) continue;
    bent.push({ x, y0: a.y, y1: b.y, line: u.line });
  }
  // Each rate label sits on its lane; labels in the same gap move apart along their lanes.
  const taken: { x: number; y: number }[] = [];
  for (const b of bent.sort((a, c) => a.x - c.x || a.y0 - c.y0)) {
    const lo = Math.min(b.y0, b.y1) + LABEL_H / 2;
    const hi = Math.max(b.y0, b.y1) - LABEL_H / 2;
    const mid = (b.y0 + b.y1) / 2;
    const clash = (y: number) =>
      taken.some((t) => Math.abs(t.x - b.x) < LABEL_W && Math.abs(t.y - y) < LABEL_H);
    let y = mid;
    for (let step = 1; clash(y) && step < 40; step++) {
      const next = mid + Math.ceil(step / 2) * LABEL_H * (step % 2 ? 1 : -1);
      if (next >= lo && next <= hi) y = next;
    }
    taken.push({ x: b.x, y });
    setBends(b.line, [[snap(b.x), snap(y)]]);
  }
  return { moved: placed.size + loose.length, lanes: bent.length };
}

/** Room a machine with no lines takes in its rows: its box and its connectors' labels. */
const LOOSE_W = 300;
const LOOSE_GAP_Y = 70;

/**
 * Puts machines with no lines in rows under the others (or where the Outpost
 * was, when it holds nothing else), as many to a row as shows the whole
 * Outpost biggest in the window.
 */
function placeLoose(
  data: RawNode[],
  inside: readonly number[],
  loose: readonly number[],
  sizeOf: (i: number) => { w: number; h: number },
  fitOf: (w: number, h: number) => number,
) {
  const snap = (v: number) => Math.round(v / GRID) * GRID;
  const set = new Set(loose);
  const others = inside.filter((i) => !set.has(i));
  const box = others.length
    ? boxOf(others.map((i) => ({ x: data[i]!.X, y: data[i]!.Y, ...sizeOf(i) })))
    : undefined;
  const cellH = Math.max(...loose.map((i) => sizeOf(i).h)) + LOOSE_GAP_Y;
  let cols = 1;
  let bestFit = -1;
  for (let c = 1; c <= loose.length; c++) {
    const rows = Math.ceil(loose.length / c);
    const w = Math.max(box ? box.x1 - box.x0 : 0, c * LOOSE_W);
    const h = (box ? box.y1 - box.y0 + BESIDE_GAP : 0) + rows * cellH;
    const fit = fitOf(w, h);
    if (fit > bestFit + 1e-9) [cols, bestFit] = [c, fit];
  }
  const rows = Math.ceil(loose.length / cols);
  const oldX = loose.map((i) => data[i]!.X);
  const oldY = loose.map((i) => data[i]!.Y);
  const cx = box ? (box.x0 + box.x1) / 2 : (Math.min(...oldX) + Math.max(...oldX)) / 2;
  const y0 = box
    ? box.y1 + BESIDE_GAP
    : (Math.min(...oldY) + Math.max(...oldY)) / 2 - (rows * cellH) / 2;
  const x0 = cx - (cols * LOOSE_W) / 2;
  loose.forEach((i, k) => {
    data[i]!.X = snap(x0 + ((k % cols) + 0.5) * LOOSE_W);
    data[i]!.Y = snap(y0 + (Math.floor(k / cols) + 0.5) * cellH);
  });
}

/** The box around nodes given by centre and size. */
function boxOf(ps: readonly Placed[]): { x0: number; x1: number; y0: number; y1: number } {
  return {
    x0: Math.min(...ps.map((p) => p.x - p.w / 2)),
    x1: Math.max(...ps.map((p) => p.x + p.w / 2)),
    y0: Math.min(...ps.map((p) => p.y - p.h / 2)),
    y1: Math.max(...ps.map((p) => p.y + p.h / 2)),
  };
}
