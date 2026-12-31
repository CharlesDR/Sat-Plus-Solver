/**
 * Plans the whole open Outpost with Sat-Plus-Solver's own solver and settings
 * (the web app's defaults, factorySolveRequest), with the pop-up's choices and
 * one plan profile on top.
 *
 * The Outpost goes into the plan as Modeler's Manual calculator sees it:
 * each junction (a connector, or a Splurger as a whole) is an item of its own,
 * each link a step that moves it from one junction to the next and never
 * backwards, and each existing machine a recipe over those items at Modeler's
 * own rates, so its count may change ("May change") or is held ("Keep as they
 * are"). Modeler balances a junction exactly unless something free sits on
 * it (a sink, a Storage Container, an open end), so such an item may not be
 * left over (the solver's rule for fluids). What stays as it is (nested
 * Outposts, depots, generators, held machines, the Outpost's outputs) is one
 * step that runs exactly once. New machines use the game's parts; a tap takes
 * a part out of a junction and an injection puts it in, which the writer turns
 * into links.
 *
 * Input ports bring up to what they bring today. A fed port that would have to
 * bring more is a shortfall: the person says whether the rest comes through
 * that port, through a new input port, or is made here. "Provided first"
 * offers the rest of what's provided (more through ports, spare outputs) from
 * the start, "optimal first" only for parts the plan can't make itself.
 */
import { MW_ITEM_ID, type Item, type Model, type Recipe } from '@sps/data';
import {
  createSolver,
  producible,
  type LpBackend,
  type ObjectiveId,
  type Solver,
  type SolveRequest,
  type SolveResult,
} from '@sps/solver';
import { createWorld, factorySolveRequest } from '@sps/world';
import type { End, Junction, Machine, Network } from './network';
import { EPS } from './outpost';

export interface Params {
  priority: 'provided' | 'optimal';
  alternates: 'off' | 'all' | 'chosen';
  chosenAlternates: string[];
  /** A dataset tier ("6-5"), or "" for no limit. */
  maxTier: string;
  /** Raw resources one extra plan may not mine (item ids); none means no such plan. */
  avoid: string[];
  /** Existing machines: their counts may change, or stay as they are. */
  machines: 'scale' | 'keep';
  /** Per part (item id), where the rest comes from when a fed input port can't bring it all. */
  shortfall: Record<string, Shortfall>;
}

/** Through the existing port (more from outside), a new input port, or made here. */
export type Shortfall = 'port' | 'new' | 'make';

export const DEFAULT_PARAMS: Params = {
  priority: 'provided',
  alternates: 'off',
  chosenAlternates: [],
  maxTier: '',
  avoid: ['sam'],
  machines: 'scale',
  shortfall: {},
};

/**
 * What an input port may bring, per minute: far beyond any plan. The solver
 * can call a bounded plan unbounded when many imports have no cap at all
 * (seen on Ph4 Depots), so ports get this instead of Infinity.
 */
const PORT_CAP = 1e6;

/**
 * A plan the pop-up offers. A goal other than scarcity is followed by scarcity,
 * so that among equally good plans the cheapest one wins (a single objective
 * leaves ties to chance and can pick very wasteful plans).
 */
export interface Profile {
  name: string;
  objectives: ObjectiveId[];
  /** Per-stage tolerance, when not the web app's default. */
  tolerance?: number;
  /** Raw resources the plan may not mine. */
  avoid?: string[];
  /** Offer every alternate recipe. */
  allAlternates?: boolean;
}

export const PROFILES: readonly Profile[] = [
  { name: 'Optimal', objectives: ['scarcity'] },
  { name: 'Balanced', objectives: ['scarcity', 'power'], tolerance: 0.05 },
  { name: 'Least power', objectives: ['power', 'scarcity'] },
  { name: 'Fewest machines', objectives: ['machines', 'scarcity'] },
  { name: 'Fewest raws', objectives: ['resources', 'scarcity'] },
  { name: 'Fewest kinds of raw', objectives: ['resourceTypes', 'scarcity'] },
  { name: 'With all alternates', objectives: ['scarcity'], allAlternates: true },
];

/**
 * The plans a solve offers: PROFILES, with one that mines none of the raws
 * picked in `params.avoid` (before "With all alternates"), and without
 * "With all alternates" when every alternate is on anyway.
 */
export function profilesFor(params: Params, name: (id: string) => string): Profile[] {
  const out = PROFILES.filter((p) => !(p.allAlternates && params.alternates === 'all'));
  const avoid = [...new Set(params.avoid)].sort();
  if (avoid.length) {
    const names = avoid.map(name).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const label =
      names.length <= 2 ? `No ${names.join(' or ')}` : `None of ${names.length} picked raws`;
    const at = out.findIndex((p) => p.allAlternates);
    out.splice(at < 0 ? out.length : at, 0, { name: label, objectives: ['scarcity'], avoid });
  }
  return out;
}

/** The plans whose miner fluid costs are bundled: every profile, with alternates off and all, at the defaults. */
export function bundledProfiles(): { params: Params; profile: Profile }[] {
  return (['off', 'all'] as const).flatMap((alternates) => {
    const params: Params = { ...DEFAULT_PARAMS, alternates };
    return profilesFor(params, (id) => id).map((profile) => ({ params, profile }));
  });
}

/**
 * A plan's settings as a request with no targets: the web app's defaults
 * (factorySolveRequest) with the pop-up's alternates and Max tier and the
 * profile's objectives and tolerance, Modeler's heaters left out. What
 * depends only on these is the same for every Outpost (`Prepared.costs`).
 */
export function settingsRequest(
  model: Pick<Model, 'recipes' | 'nodes' | 'scarcityUsage'>,
  version: string,
  params: Params,
  profile: Profile,
): SolveRequest {
  const world = createWorld('', version);
  const f = world.factories[0]!;
  const toggles: Record<string, boolean> = {};
  // Modeler's heaters burn fuel into Energized Slug Slime; ours make Steam (A17). Leave them out.
  for (const r of model.recipes) if (r.heater) toggles[r.id] = false;
  if (params.alternates === 'chosen') for (const id of params.chosenAlternates) toggles[id] = true;
  f.request = {
    targets: [],
    objectives: profile.objectives,
    alternates: params.alternates === 'all' || profile.allAlternates === true,
    recipes: toggles,
    maxTier: params.maxTier === '' ? null : params.maxTier,
  };
  return {
    ...factorySolveRequest(world, model, f.id),
    ...(profile.tolerance !== undefined ? { tolerance: profile.tolerance } : {}),
  };
}

/** Item id of a junction; recipe ids of an existing machine, a link (and its reverse), a tap and an injection. */
export const junctionItem = (j: number) => `oa:j${j}`;
export const machineRecipe = (node: number) => `oa:m${node}`;
export const linkRecipe = (l: number) => `oa:l${l}`;
export const backRecipe = (l: number) => `oa:b${l}`;
export const tapRecipe = (j: number) => `oa:t${j}`;
export const injectRecipe = (j: number) => `oa:i${j}`;
export const isPseudo = (id: string) => id.startsWith('oa:');
/** The step for everything that stays as it is, and the item that makes it run exactly once. */
const FIXED = 'oa:fixed';
/**
 * Every step of the Outpost also makes this, and the plan wants it (the fixed
 * step makes enough): the solver keeps only steps that make something wanted,
 * and a step here may be needed only to take up what a fixed one makes, or to
 * use what's made (a Space Elevator makes nothing).
 */
const ANY = 'oa:any';
const LINK = 'oa-link';
/**
 * What a link, tap or injection moves per "machine", per minute: so much that
 * it barely counts under "Fewest machines".
 */
const LINK_RATE = 1e4;
/**
 * What any junction may bring from nowhere, per minute: far below what any
 * check sees, but it lets the solver reach loops of existing machines.
 */
const SEED = 1e-9;
/**
 * What a minute of a part brought in beyond today costs, in every goal: more
 * through a fed input port, or through a new one. Far below what making it
 * here costs, so the plan still prefers it to that ("provided first"), but
 * not free: a machine already here that makes it from what comes in today
 * wins (free imports let a plan swap such a machine for an import and sink
 * its inputs).
 */
const EXTRA = 1e-6;

/** How the plan sees one junction. */
export interface Shape {
  junction: Junction;
  /** Constant makers less constant takers, per minute: what stays as it is. */
  fixed: number;
  /** What its free supplies (unfed input ports, open Splurger inputs, Storage Containers) bring today. */
  base: number;
  /**
   * Fed input ports here. What one brings is part of the parent's balance, so
   * it brings just what it does today (in `fixed`); more is a shortfall to settle.
   */
  fed: number[];
  /** What the fed input ports bring today. */
  fedToday: number;
  /** A supply here can bring more without asking: an unfed input port or an open Splurger input. */
  openEnded: boolean;
  /** What it has over may go somewhere: a sink, a Storage Container, an open end, or nothing takes from it. */
  outlet: boolean;
  /** An unlinked output: drawing on it is using what's spare. */
  spare: boolean;
  /** An open input: something takes here, and nothing links in, makes or brings anything. */
  need: boolean;
  /** What its takers take today, per minute. */
  taken: number;
  /** What leaves through an unlinked main output today and must still leave: a product, not to be drawn on. */
  kept: number;
  /** Something here runs backwards today (a shortage a parent covers), so its links may too. */
  backwards: boolean;
}

/** The plan's model of one Outpost: shared by every profile's solve. */
export interface Prepared {
  network: Network;
  model: Model;
  solver: Solver;
  /**
   * A solver on the game's recipes alone, for what doesn't depend on the
   * Outpost: the cost of each miner fluid supplied from outside, per plan
   * profile and settings. The driver seeds it from the bundled table and
   * its own saved costs.
   */
  costs: Solver;
  shapes: Shape[];
  /** Existing machines the plan may change (node indices). */
  variable: Set<number>;
  fixedPorts: ReadonlySet<number>;
  /** Per junction, its net: the junctions its links join it to (by the net's lowest junction id). */
  netOf: number[];
  /** Open inputs whose part nothing can make, here or from raws: they stay open (junction ids). */
  unmakeable: Set<number>;
}

/**
 * Existing machines whose count the plan may change: production machines,
 * unless they are kept. One that makes nothing Modeler shows (a Space
 * Elevator) is what the Outpost is for, so it stays.
 */
export function isVariable(m: Machine, params: Params): boolean {
  if (m.count === undefined) return true;
  return params.machines === 'scale' && m.recipe.kind === 'production' && m.outs.length > 0;
}

export function prepare(
  model: Model,
  network: Network,
  params: Params,
  backend: LpBackend,
  fixedPorts: ReadonlySet<number> = new Set(),
): Prepared {
  const machineOf = new Map(network.machines.map((m) => [m.node, m]));
  const variable = new Set(
    network.machines.filter((m) => isVariable(m, params)).map((m) => m.node),
  );
  const shapes = network.junctions.map((j) => shapeOf(j, machineOf, variable, fixedPorts));

  const virtual = (id: string, name: string, form: Item['form']): Item => ({
    id,
    name,
    form,
    sinkPoints: 0,
    tier: '0-0',
  });
  // A fluid may not be left over (avoidFluidByproducts): so are the junctions Modeler balances exactly.
  const items: Item[] = [virtual(FIXED, 'As it is', 'fluid'), virtual(ANY, 'Outpost', 'virtual')];
  for (const s of shapes)
    items.push(
      virtual(
        junctionItem(s.junction.id),
        `${s.junction.part} (${s.junction.id})`,
        s.outlet ? 'virtual' : 'fluid',
      ),
    );
  const recipes: Recipe[] = [];
  /** A step over items: positive amounts are made, negative taken. */
  const step = (
    id: string,
    name: string,
    machine: string,
    flow: Map<string, number>,
    powerMW: number,
  ) => {
    const list = [...flow]
      .filter(([, v]) => Math.abs(v) > EPS)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    recipes.push({
      id,
      name,
      machine,
      // As conversion generators, the solver's prunes and simplicity leave them alone,
      // and its tidy-up prefers them: existing machines over new ones.
      kind: 'generator',
      alternate: false,
      tier: '0-0',
      inputs: list.filter(([, v]) => v < 0).map(([item, v]) => ({ item, rate: -v })),
      outputs: [
        ...list.filter(([, v]) => v > 0).map(([item, rate]) => ({ item, rate })),
        ...(id === FIXED ? [] : [{ item: ANY, rate: 1 }]),
      ],
      powerMW,
      clock: 1,
      source: 'generated',
    });
  };
  const flowOf = (pairs: [string, number][]) => {
    const flow = new Map<string, number>();
    for (const [item, v] of pairs) flow.set(item, (flow.get(item) ?? 0) + v);
    return flow;
  };
  step(
    FIXED,
    'As it is',
    LINK,
    flowOf([
      [FIXED, 1],
      [ANY, 1],
      ...shapes.map((s): [string, number] => [junctionItem(s.junction.id), s.fixed]),
    ]),
    0,
  );
  for (const m of network.machines) {
    if (!variable.has(m.node)) continue;
    const flow = flowOf([
      ...m.ins.map((x): [string, number] => [junctionItem(x.junction), -x.rate]),
      ...m.outs.map((x): [string, number] => [junctionItem(x.junction), x.rate]),
    ]);
    step(machineRecipe(m.node), m.name, m.recipe.machine, flow, m.recipe.powerMW);
  }
  for (const l of network.links) {
    if (l.from === l.to) continue;
    const a = junctionItem(l.from);
    const b = junctionItem(l.to);
    step(
      linkRecipe(l.id),
      `Belt ${l.id}`,
      LINK,
      flowOf([
        [a, -LINK_RATE],
        [b, LINK_RATE],
      ]),
      0,
    );
    if (shapes[l.from]!.backwards || shapes[l.to]!.backwards)
      step(
        backRecipe(l.id),
        `Belt ${l.id} back`,
        LINK,
        flowOf([
          [b, -LINK_RATE],
          [a, LINK_RATE],
        ]),
        0,
      );
  }
  for (const s of shapes) {
    const j = s.junction;
    if (j.item === undefined || j.item === MW_ITEM_ID) continue;
    const n = junctionItem(j.id);
    if (j.from && !(s.spare && s.kept > EPS))
      step(
        tapRecipe(j.id),
        `Take ${j.part}`,
        LINK,
        flowOf([
          [n, -LINK_RATE],
          [j.item, LINK_RATE],
        ]),
        0,
      );
    if (j.into)
      step(
        injectRecipe(j.id),
        `Feed ${j.part}`,
        LINK,
        flowOf([
          [j.item, -LINK_RATE],
          [n, LINK_RATE],
        ]),
        0,
      );
  }
  const augmented: Model = {
    ...model,
    items: [...model.items, ...items],
    machines: [...model.machines, { id: LINK, name: 'Link', powerMW: 0 }],
    recipes: [...model.recipes, ...recipes],
  };
  const root = network.junctions.map((j) => j.id);
  const find = (a: number): number => (root[a] === a ? a : (root[a] = find(root[a]!)));
  for (const l of network.links) {
    const [a, b] = [find(l.from), find(l.to)];
    if (a !== b) root[Math.max(a, b)] = Math.min(a, b);
  }
  const netOf = root.map((_, i) => find(i));
  // What the game's recipes can make from raws and from what the Outpost has (Modeler's heaters aside).
  const given = shapes.flatMap((s) =>
    s.junction.item !== undefined && (s.junction.makers.length > 0 || s.junction.ins.length > 0)
      ? [s.junction.item]
      : [],
  );
  const can = producible(
    model.recipes.filter((r) => !r.heater),
    given,
  );
  const unmakeable = new Set(
    shapes
      .filter((s) => s.need && s.junction.item !== undefined && !can.has(s.junction.item))
      .map((s) => s.junction.id),
  );
  return {
    network,
    model: augmented,
    solver: createSolver(augmented, snapped(backend)),
    costs: costSolver(model, backend),
    shapes,
    variable,
    fixedPorts,
    netOf,
    unmakeable,
  };
}

/** `Prepared.costs`: the solver on the game's recipes alone, as the bundled costs are made too. */
export function costSolver(model: Model, backend: LpBackend): Solver {
  return createSolver(model, snapped(backend));
}

/**
 * What HiGHS may leave a variable outside its bounds by. Its own tolerance is
 * 1e-7; the solver's check allows 1e-9, which the many links of a whole
 * Outpost sometimes miss by a sliver (-1.25e-9 seen).
 */
const NOISE = 1e-8;

/** The backend, with values within NOISE of a bound put on it. */
function snapped(inner: LpBackend): LpBackend {
  return {
    async solve(model, options) {
      const sol = await inner.solve(model, options);
      if (!sol.values) return sol;
      const values = new Map(sol.values);
      for (const v of model.variables) {
        const x = values.get(v.name);
        if (x === undefined) continue;
        if (v.lo !== undefined && x < v.lo && x >= v.lo - NOISE) values.set(v.name, v.lo);
        else if (v.hi !== undefined && x > v.hi && x <= v.hi + NOISE) values.set(v.name, v.hi);
      }
      return { ...sol, values };
    },
  };
}

function shapeOf(
  j: Junction,
  machineOf: ReadonlyMap<number, Machine>,
  variable: ReadonlySet<number>,
  fixedPorts: ReadonlySet<number>,
): Shape {
  const s: Shape = {
    junction: j,
    fixed: 0,
    base: 0,
    fed: [],
    fedToday: 0,
    openEnded: false,
    outlet: false,
    spare: j.takers.length === 0 && j.outs.length === 0,
    need: j.makers.length === 0 && j.ins.length === 0 && j.takers.length > 0,
    taken: 0,
    kept: 0,
    backwards: false,
  };
  const today = (m: End) =>
    m.kind === 'machine' ? m.rate * (machineOf.get(m.node)?.count ?? 0) : (m.rate ?? 0);
  for (const m of [...j.makers, ...j.takers]) if (today(m) < -EPS) s.backwards = true;
  for (const m of j.takers) s.taken += today(m);
  for (const m of j.makers) {
    if (m.kind === 'machine') {
      if (!variable.has(m.node)) s.fixed += today(m);
    } else if (m.kind === 'fixed') {
      // Modeler leaves a junction with an unknown amount on it unbalanced.
      if (m.rate === undefined) s.outlet = true;
      else s.fixed += m.rate;
    } else if (m.kind === 'port') {
      if (fixedPorts.has(m.k)) s.fixed += m.rate ?? 0;
      else if (m.fed && m.rate !== undefined) {
        s.fixed += m.rate;
        s.fed.push(m.k);
        s.fedToday += m.rate;
      } else {
        s.base += Math.max(0, m.rate ?? 0);
        s.openEnded = true;
      }
    } else if (m.kind === 'open') {
      s.base += Math.max(0, m.rate ?? 0);
      s.openEnded = true;
    } else if (m.kind === 'store') s.base += Math.max(0, m.rate ?? 0);
  }
  for (const m of j.takers) {
    if (m.kind === 'machine') {
      if (!variable.has(m.node)) s.fixed -= today(m);
    } else if (m.kind === 'fixed' || m.kind === 'outPort') {
      if (m.rate === undefined) s.outlet = true;
      // An output port keeps today's flow, fed outside or not: the outpost's outputs stay the same.
      else s.fixed -= m.rate;
    } else {
      // Sinks, Storage Containers and open Splurger outputs: what goes there today still does, and more may.
      s.outlet = true;
      if (m.rate !== undefined) s.fixed -= m.rate;
    }
  }
  if (s.spare) {
    s.outlet = true;
    // A machine's main output left unlinked is what the Outpost makes (a WIP Outpost has no ports yet):
    // at least today's amount still goes out. What other outputs leave unlinked is spare.
    for (const m of j.makers)
      if (m.kind === 'machine' && m.k === 0) {
        s.kept += today(m);
        if (variable.has(m.node)) s.fixed -= today(m);
      }
  }
  return s;
}

/** A part taken out of a junction (a tap) or put into one (an injection), per minute. */
export interface Draw {
  junction: number;
  item: string;
  rate: number;
}

export interface Planned {
  result: SolveResult;
  request: SolveRequest;
  prepared: Prepared;
  /** Planned count of each existing machine the plan may change. */
  counts: Map<number, number>;
  /** What each existing link carries in the plan, per link id. */
  flows: Map<number, number>;
  taps: Draw[];
  injections: Draw[];
  /** What each junction's supplies bring in the plan, per junction id. */
  supply: Map<number, number>;
  /** Fed input ports that bring more than today, and how much more: for the check after Apply. */
  portImports: { k: number; part: string; rate: number }[];
  /** Parts brought in through a new input port, per item. */
  newPorts: Map<string, number>;
  /** Fed input ports that would have to bring more, with no answer yet on where the rest comes from. */
  shortfalls: { item: string; today: number; wanted: number }[];
  /** Spare fluids left unused because the plan would use only part of them (junction ids). */
  leftOut: Set<number>;
  /** Open inputs left open because nothing here can make their part (junction ids). */
  leftOpen: Set<number>;
  /** Optimal first: parts taken from what's provided because the plan can't make them. */
  forced: string[];
}

export async function plan(
  prep: Prepared,
  version: string,
  params: Params,
  profile: Profile = PROFILES[0]!,
): Promise<Planned> {
  const { shapes } = prep;
  const provided = params.priority === 'provided';
  const offered = new Set<string>();
  const leftOut = new Set<number>();
  /** Open inputs of parts the plan can't make: they stay open. */
  const leftOpen = new Set<number>(prep.unmakeable);
  const forced: string[] = [];
  const offer = (item: string | undefined) => item !== undefined && (provided || offered.has(item));
  /** May a fed port of this part bring more than today? */
  const moreThroughPort = (item: string) => {
    const r = params.shortfall[item];
    return r === 'port' || (r === undefined && offer(item));
  };
  const fluid = new Set(
    prep.model.items.filter((i) => i.form === 'fluid' && !isPseudo(i.id)).map((i) => i.id),
  );
  /**
   * Nets the plan may link to at one junction only. Two new links to one net
   * close a loop of links (the new machines join them again), and Modeler
   * can't tell how much each link of a loop carries ("?").
   */
  const only = new Map<number, number>();
  /** Nets where one junction wasn't enough: their links stay a loop. */
  const loose = new Set<number>();
  /** Open inputs the plan may not link into: a link closes the input, so it must bring all the input takes. */
  const noFeed = new Set<number>();
  let lastOnly: number[] = [];

  const base = settingsRequest(prep.model, version, params, profile);
  // Miner fluid costs depend only on the settings, not on the Outpost: worked out once for every round.
  const supplyCosts = await prep.costs.supplyCosts(base);
  const request = (): SolveRequest => {
    const imports: { item: string; cap: number }[] = [];
    const extra = new Set<string>();
    const exclude = new Set(base.recipes?.exclude ?? []);
    for (const s of shapes) {
      const { id, item } = s.junction;
      const more = s.fed.length > 0 && item !== undefined && moreThroughPort(item);
      const open = leftOpen.has(id) || (s.openEnded && offer(item)) || more;
      imports.push({ item: junctionItem(id), cap: (open ? PORT_CAP : s.base) + SEED });
      // Anything brought beyond today's amount costs a little, so no plan takes more than it uses.
      if (open) extra.add(junctionItem(id));
      if (leftOut.has(id) || (s.outlet && !offer(item))) exclude.add(tapRecipe(id));
      if (noFeed.has(id)) exclude.add(injectRecipe(id));
      const at = only.get(prep.netOf[id]!);
      if (at !== undefined && at !== id) {
        exclude.add(tapRecipe(id));
        exclude.add(injectRecipe(id));
      }
    }
    for (const [item, r] of Object.entries(params.shortfall))
      if (r === 'new' && offer(item)) {
        imports.push({ item, cap: PORT_CAP });
        extra.add(item);
      }
    const cost = { resources: EXTRA, scarcity: EXTRA, machines: EXTRA, power: EXTRA };
    const limits = { ...(base.resourceLimits ?? {}) };
    for (const item of profile.avoid ?? []) limits[item] = 0;
    return {
      ...base,
      targets: [
        { item: ANY, rate: 1 },
        { item: FIXED, rate: 1 },
      ],
      imports: imports.sort((a, b) => (a.item < b.item ? -1 : 1)),
      recipes: { ...base.recipes, exclude: [...exclude].sort() },
      avoidFluidByproducts: true,
      // Every import's cost is given, so none is costed by a plan of its own.
      costImports: true,
      importCosts: imports.map((i) => ({
        item: i.item,
        rate: 1,
        cost: extra.has(i.item) ? cost : {},
        resourceTypes: [],
      })),
      ...(Object.keys(limits).length ? { resourceLimits: limits } : {}),
      supplyCosts,
    };
  };

  let req = request();
  let result = await prep.solver.solve(req);
  for (let round = 0; round < 16; round++) {
    if ((result.status === 'unreachable' || result.status === 'infeasible') && lastOnly.length) {
      // One junction wasn't enough for these nets: let them have the loop.
      for (const net of lastOnly) {
        only.delete(net);
        loose.add(net);
      }
      lastOnly = [];
    } else if (result.status === 'unreachable' || result.status === 'infeasible') {
      const parts = [
        ...new Set(
          result.diagnostics.flatMap((d) =>
            d.code === 'unreachable'
              ? [partOf(prep, d.item)]
              : d.code === 'infeasible'
                ? d.relaxations.flatMap((x) => (x.kind === 'import' ? [partOf(prep, x.item)] : []))
                : [],
          ),
        ),
      ].filter((item): item is string => item !== undefined);
      // Optimal first: offer what's provided of a part only when the plan can't make it.
      const offerNow = provided ? [] : parts.filter((item) => !offered.has(item));
      for (const item of offerNow) {
        offered.add(item);
        forced.push(item);
      }
      if (offerNow.length === 0) {
        // Still can't: what nothing here can feed stays an open input, as it is today. That's an open
        // input of a part that's short, or one the short junctions' makers wait on.
        const short = result.diagnostics.flatMap((d) =>
          d.code === 'infeasible'
            ? d.relaxations.flatMap((x) => (x.kind === 'import' ? [x.item] : []))
            : [],
        );
        const behind = upstreamNeeds(
          prep,
          short.flatMap((item) => (/^oa:j(\d+)$/.test(item) ? [Number(item.slice(4))] : [])),
        );
        const open = shapes.filter(
          (s) =>
            s.need &&
            !leftOpen.has(s.junction.id) &&
            (parts.includes(s.junction.item!) || behind.has(s.junction.id)),
        );
        if (open.length === 0) break;
        for (const s of open) leftOpen.add(s.junction.id);
      }
    } else if (result.status === 'ok') {
      // A spare fluid can't go to a sink: draw on it whole, or not at all.
      const usage = usageOf(result);
      const partial = shapes.filter((s) => {
        const { id, item } = s.junction;
        if (!s.spare || item === undefined || !fluid.has(item) || leftOut.has(id)) return false;
        const taken = (usage.get(tapRecipe(id)) ?? 0) * LINK_RATE;
        if (taken <= EPS) return false;
        const made = madeAt(prep, s, usage);
        return taken < made - EPS * Math.max(1, made);
      });
      for (const s of partial) leftOut.add(s.junction.id);
      // An open input that would get some through a new link and the rest from outside stays open instead:
      // in Modeler a linked input takes only what its links bring.
      const brought = new Map(result.imports.map((i) => [i.item, i.rate]));
      const mixed = shapes.filter((s) => {
        const id = s.junction.id;
        if (!s.need || noFeed.has(id)) return false;
        const fed =
          ((usage.get(injectRecipe(id)) ?? 0) - (usage.get(tapRecipe(id)) ?? 0)) * LINK_RATE;
        return fed > EPS && (brought.get(junctionItem(id)) ?? 0) > EPS;
      });
      for (const s of mixed) noFeed.add(s.junction.id);
      // Several junctions of one net linked to: keep the Splurger, else the one that moves the most.
      const points = new Map<number, Map<number, number>>();
      for (const s of shapes) {
        const id = s.junction.id;
        const moved =
          Math.abs((usage.get(tapRecipe(id)) ?? 0) - (usage.get(injectRecipe(id)) ?? 0)) *
          LINK_RATE;
        if (moved <= EPS) continue;
        const net = prep.netOf[id]!;
        if (loose.has(net)) continue;
        const m = points.get(net) ?? new Map<number, number>();
        m.set(id, moved);
        points.set(net, m);
      }
      lastOnly = [];
      for (const [net, m] of points) {
        if (m.size < 2) continue;
        const hub = (id: number) =>
          shapes[id]!.junction.from?.kind === 'slot' && shapes[id]!.junction.into?.kind === 'slot'
            ? 1
            : 0;
        const best = [...m].sort(([a, x], [b, y]) => hub(b) - hub(a) || y - x || a - b)[0]![0];
        only.set(net, best);
        lastOnly.push(net);
      }
      if (partial.length === 0 && mixed.length === 0 && lastOnly.length === 0) break;
    } else break;
    req = request();
    result = await prep.solver.solve(req);
  }
  return readPlan(prep, params, result, req, leftOut, leftOpen, forced);
}

/** Open inputs the given junctions wait on: through their links and makers, back to where nothing comes in. */
function upstreamNeeds(prep: Prepared, start: number[]): Set<number> {
  const { network, shapes } = prep;
  const makers = new Map<number, number[][]>();
  for (const m of network.machines)
    for (const o of m.outs)
      makers.set(o.junction, [...(makers.get(o.junction) ?? []), m.ins.map((x) => x.junction)]);
  const seen = new Set<number>();
  const out = new Set<number>();
  const todo = [...start];
  while (todo.length) {
    const id = todo.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    if (shapes[id]!.need) out.add(id);
    for (const l of network.junctions[id]!.ins) todo.push(network.links[l]!.from);
    for (const ins of makers.get(id) ?? []) todo.push(...ins);
  }
  return out;
}

/** Recipe id → machines. */
function usageOf(result: SolveResult): Map<string, number> {
  return new Map(result.recipes.map((u) => [u.id, u.machines]));
}

/** The game's part a solver item stands for: a junction's part, or the item itself. */
function partOf(prep: Prepared, item: string): string | undefined {
  const m = /^oa:j(\d+)$/.exec(item);
  return m ? prep.shapes[Number(m[1])]?.junction.item : isPseudo(item) ? undefined : item;
}

/** What the junction's makers make in the plan. */
export function madeAt(prep: Prepared, s: Shape, usage: ReadonlyMap<string, number>): number {
  let made = 0;
  const machineOf = new Map(prep.network.machines.map((m) => [m.node, m]));
  for (const m of s.junction.makers)
    if (m.kind === 'machine')
      made +=
        m.rate *
        (prep.variable.has(m.node)
          ? (usage.get(machineRecipe(m.node)) ?? 0)
          : (machineOf.get(m.node)?.count ?? 0));
    else if (m.kind === 'fixed') made += m.rate ?? 0;
  return made;
}

function readPlan(
  prep: Prepared,
  params: Params,
  result: SolveResult,
  request: SolveRequest,
  leftOut: Set<number>,
  leftOpen: Set<number>,
  forced: string[],
): Planned {
  const usage = usageOf(result);
  const counts = new Map<number, number>();
  for (const node of prep.variable) counts.set(node, usage.get(machineRecipe(node)) ?? 0);
  const flows = new Map<number, number>();
  for (const l of prep.network.links)
    flows.set(
      l.id,
      ((usage.get(linkRecipe(l.id)) ?? 0) - (usage.get(backRecipe(l.id)) ?? 0)) * LINK_RATE,
    );
  const imported = new Map(result.imports.map((i) => [i.item, i.rate]));
  const taps: Draw[] = [];
  const injections: Draw[] = [];
  const supply = new Map<number, number>();
  const portImports: Planned['portImports'] = [];
  const short = new Map<string, { today: number; wanted: number }>();
  for (const s of prep.shapes) {
    const { id, item, part } = s.junction;
    let tap = (usage.get(tapRecipe(id)) ?? 0) * LINK_RATE;
    let inject = (usage.get(injectRecipe(id)) ?? 0) * LINK_RATE;
    // Taking a part out of a junction and putting it back in is no link at all.
    const both = Math.min(tap, inject);
    tap -= both;
    inject -= both;
    if (item !== undefined) {
      if (tap > EPS) taps.push({ junction: id, item, rate: tap });
      if (inject > EPS) injections.push({ junction: id, item, rate: inject });
    }
    const brought = imported.get(junctionItem(id)) ?? 0;
    if (brought > EPS) supply.set(id, brought);
    // A fed port brings today's amount for sure; what the junction brings in beyond that, it brings more.
    const more = brought - s.base;
    if (s.fed.length && item !== undefined && more > EPS * Math.max(1, s.fedToday)) {
      if (params.shortfall[item] === undefined) {
        const t = short.get(item) ?? { today: 0, wanted: 0 };
        t.today += s.fedToday;
        t.wanted += s.fedToday + more;
        short.set(item, t);
      }
      portImports.push({ k: s.fed[0]!, part, rate: more });
    }
  }
  const newPorts = new Map<string, number>();
  for (const i of result.imports)
    if (!isPseudo(i.item) && i.rate > EPS)
      newPorts.set(i.item, (newPorts.get(i.item) ?? 0) + i.rate);
  return {
    result,
    request,
    prepared: prep,
    counts,
    flows,
    taps,
    injections,
    supply,
    portImports,
    newPorts,
    shortfalls: [...short]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([item, t]) => ({ item, ...t })),
    leftOut,
    leftOpen,
    forced,
  };
}
