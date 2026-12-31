/**
 * The Optimal Solve driver the Modeler add-on runs: `node driver.mjs <request.json> <response.json>`.
 *
 * - `analyze`: what the open Outpost needs, has spare and can import (the pop-up's summary).
 * - `solve`: plans the whole Outpost with Sat-Plus-Solver's solver once per plan profile, for
 *   the pop-up's table of plans and each plan's details; or, first, the input ports the plans
 *   want more from, for the person to say where the rest comes from.
 * - `write`: the picked plan again, written into a copy of the save and laid out, for the
 *   add-on to import as one undoable step.
 * - `picks`: the batch pop-up's table for a recipe-data version (run when the add-on is built).
 * - `costs`: the miner fluid costs of every plan profile at the default settings, for a
 *   recipe-data version (run when the add-on is built; `supply-costs.json` beside its model).
 * - `batch`: one full machine per part of a tier added to the open Outpost, then cleaned up.
 * - `cleanup`: the open Outpost laid out again, with pass-through Splurgers taken out and hubs added.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MW_ITEM_ID, type Model } from '@sps/data';
import { compareTiers, createHighsBackend } from '@sps/solver';
import { readNetwork, type Network } from './network';
import { EPS, namesOf, type Live, type Names, type Save } from './outpost';
import {
  bundledProfiles,
  costSolver,
  DEFAULT_PARAMS,
  isPseudo,
  plan,
  prepare,
  profilesFor,
  settingsRequest,
  type Params,
  type Planned,
  type Prepared,
  type Profile,
} from './plan';
import { layoutOutpost, type Connectors } from './layout';
import { writePlan, type Written } from './write';
import { addBatch, batchPicks, chooseParts, type BatchPicks } from './batch';
import { openCache, toJson, fromJson } from './cache';
import { gatherLeftovers, leftoverSplurgers, tidySplurgers } from './cleanup';

interface Request {
  mode: 'analyze' | 'solve' | 'write' | 'picks' | 'costs' | 'batch' | 'cleanup';
  version: string;
  /** model.json for the version. */
  model: string;
  /** The exported save. */
  save: string;
  live: Live;
  outpost: number;
  params?: Partial<Params>;
  /** Input ports of the Outpost that can't bring more: their supplier outside has a fixed amount. */
  fixedPorts?: number[];
  /** Where `write` writes the new save. */
  out?: string;
  /** `write`: the plan picked, by name. */
  plan?: string;
  /** Modeler's canvas in pixels, to fit the layout to it. */
  window?: { width: number; height: number };
  /** `write`: lay out the whole Outpost again (default) or put the new machines beside the others. */
  layout?: 'all' | 'beside';
  /** `picks`: where to write the table; `batch`: where to read it. */
  picks?: string;
  /**
   * `batch`: the parts ticked (ids), and whether alternates, fluid parts,
   * Packager recipes and intermediates are let in.
   */
  items?: string[];
  alts?: boolean;
  fluids?: boolean;
  packager?: boolean;
  intermediates?: boolean;
  /** `batch`, `cleanup`: take out and add Splurgers (default) or only move nodes. */
  splurgers?: boolean;
  /** `write` for one-click solve: report a failed plan, a shortfall or nothing to change instead of writing. */
  quick?: boolean;
}

interface Response {
  ok: boolean;
  title?: string;
  lines: string[];
  /** `analyze`: there is something to plan. `solve`: there are plans to pick from. */
  ready: boolean;
  /** `analyze`: what the outpost needs and has, one labelled row each. */
  facts?: Fact[];
  /** `solve`: the plans' table, one row of cells per plan, and each plan's details. */
  columns?: string[];
  plans?: { name: string; cells: string[]; details: Details }[];
  /** `solve`: parts the plans want more of than their input ports bring today, with no answer yet. */
  shortfalls?: { item: string; name: string; today: number; more: number }[];
  /** `solve`: parts that come in through ports nothing feeds yet, which may bring more without asking. */
  openPorts?: string[];
  save?: string;
  expect?: Written['expect'];
  /** Existing nodes in nested Outposts, whose counts must not change. */
  keep?: number[];
  /** What the plan takes through each input port of the Outpost beyond today, by port. */
  portImports?: { k: number; part: string; rate: number }[];
  /** How many nodes the new save holds. */
  nodes?: number;
  /** `batch`, `cleanup`: old node index → new, -1 for a node that went (absent: none went). */
  renumber?: number[];
  /** `batch`: the machines added, by index in the new save. */
  added?: number[];
  /** `batch`, `cleanup`: Splurgers taken out and added. */
  splurgers?: { removed: number; added: number; gathered: number };
  /** `analyze`: the pop-up's choices for this recipe data. */
  tiers?: { value: string; label: string }[];
  alternates?: { id: string; name: string; machine: string }[];
  /** `analyze`: the raw resources a plan can be told not to mine. */
  raws?: { id: string; name: string }[];
  error?: string;
}

/** A labelled row about the outpost; {@code all} lists everything when {@code text} is cut short. */
interface Fact {
  label: string;
  text: string;
  all?: string[];
}

/** A plan's details: headline numbers, short lists of name and value, then notes. */
interface Details {
  chips: { value: string; label: string }[];
  cards: { title: string; unit: string; rows: { name: string; value: string }[] }[];
  notes: string[];
}

const here = dirname(fileURLToPath(import.meta.url));
/** The miner fluid costs bundled beside a version's model.json (`costs`). */
const SUPPLY_COSTS = 'supply-costs.json';
/** Saves what the run learned for the next one, once the answer is ready. */
let saveCache: (() => void) | undefined;

async function main(argv: string[]): Promise<Response> {
  const [requestPath] = argv;
  if (!requestPath) throw new Error('usage: driver.mjs <request.json> <response.json>');
  const req = JSON.parse(readFileSync(requestPath, 'utf8')) as Request;
  const model = JSON.parse(readFileSync(req.model, 'utf8')) as Model;
  if (req.mode === 'picks') {
    const picks = await batchPicks(
      model,
      req.version,
      createHighsBackend({ locateFile: (f: string) => join(here, f) }),
    );
    writeFileSync(req.picks!, JSON.stringify(picks));
    return { ok: true, ready: true, lines: [] };
  }
  if (req.mode === 'costs') {
    const costs = costSolver(
      model,
      createHighsBackend({ locateFile: (f: string) => join(here, f) }),
    );
    for (const { params, profile } of bundledProfiles())
      await costs.supplyCosts(settingsRequest(model, req.version, params, profile));
    writeFileSync(req.out!, toJson(costs.costEntries()));
    return { ok: true, ready: true, lines: [] };
  }
  const save = JSON.parse(readFileSync(req.save, 'utf8')) as Save;
  const names = namesOf(model);
  if (req.mode === 'batch' || req.mode === 'cleanup') return tidy(req, save, names);
  const network = readNetwork(save, req.live, req.outpost, names);
  const name = (id: string) => names.itemName.get(id) ?? id;
  const params: Params = {
    ...DEFAULT_PARAMS,
    ...req.params,
    shortfall: { ...(req.params?.shortfall ?? {}) },
  };
  if (req.mode === 'analyze')
    return { ...analyze(network, params, names, name), ...options(model, names) };

  const backend = createHighsBackend({ locateFile: (f: string) => join(here, f) });
  const prep = prepare(model, network, params, backend, new Set(req.fixedPorts ?? []));
  const cache = openCache(join(here, 'cache'), buildHash());
  const dataHash = model.meta.dataHash;
  prep.costs.seedCosts(cache.costs(dataHash));
  try {
    prep.costs.seedCosts(fromJson(readFileSync(join(dirname(req.model), SUPPLY_COSTS), 'utf8')));
  } catch {
    // No bundled costs for this version: they are worked out and saved.
  }
  prep.solver = cache.remember(prep.solver, toJson(prep.model));
  saveCache = () => cache.saveCosts(dataHash, prep.costs.costEntries());
  const machineName = new Map(model.machines.map((m) => [m.id, m.name]));
  const profiles = profilesFor(params, name);

  if (req.mode === 'write') {
    // The plan the person picked: solved again (the same input gives the same plan), written and laid out.
    const profile = profiles.find((p) => p.name === req.plan) ?? profiles[0]!;
    const planned = await plan(prep, req.version, params, profile);
    if (req.quick) {
      // One-click solve: the plan has not been shown, so anything the full pop-up would stop at is reported instead.
      if (planned.result.status !== 'ok')
        return { ok: true, title: network.title, ready: false, lines: failure(planned, name) };
      if (planned.shortfalls.length)
        return {
          ok: true,
          title: network.title,
          ready: false,
          lines: [],
          shortfalls: planned.shortfalls
            .map((s) => ({
              item: s.item,
              name: name(s.item),
              today: s.today,
              more: s.wanted - s.today,
            }))
            .sort((a, b) => b.more - a.more || (a.name < b.name ? -1 : 1)),
          openPorts: openPorts(prep, name),
        };
    }
    if (planned.result.status !== 'ok')
      throw new Error(`The ${profile.name} plan could not be made again.`);
    const written = writePlan(save, req.live, planned, model, names);
    if (
      req.quick &&
      written.groups.length === 0 &&
      written.changed.length === 0 &&
      planned.taps.length === 0 &&
      planned.injections.length === 0
    )
      return {
        ok: true,
        title: network.title,
        ready: false,
        lines: [
          'Nothing to change: with your last settings, the outpost is already the best plan.',
        ],
      };
    if (!req.out) throw new Error('No output path for the new save.');
    const fresh = new Set<number>();
    for (let i = save.Data.length; i < written.save.Data.length; i++)
      if (written.save.Data[i]!.Parent === req.outpost) fresh.add(i);
    await layoutOutpost(written.save, req.outpost, {
      ...connectorsOf(written.save, req.live, names, req.window),
      mode: req.layout ?? 'all',
      fresh,
    });
    writeFileSync(req.out, JSON.stringify(written.save));
    return {
      ok: true,
      title: network.title,
      ready: true,
      lines: [],
      save: req.out,
      expect: written.expect,
      keep: inside(save, req.outpost).filter((i) => save.Data[i]!.Parent !== req.outpost),
      portImports: planned.portImports,
      nodes: written.save.Data.length,
    };
  }

  // Every profile; plans that come out the same share a row.
  const made: Card[] = [];
  const unavailable: string[] = [];
  const short = new Map<string, { today: number; more: number }>();
  let first: Planned | undefined;
  for (const profile of profiles) {
    const planned = await plan(prep, req.version, params, profile);
    first ??= planned;
    if (process.env.OPTIMAL_SOLVE_DEBUG && req.out)
      writeFileSync(
        `${req.out}.${profile.name}.debug.json`,
        JSON.stringify({ request: planned.request, result: planned.result }, null, 1),
      );
    if (planned.result.status !== 'ok') {
      unavailable.push(profile.name);
      continue;
    }
    for (const s of planned.shortfalls) {
      const t = short.get(s.item) ?? { today: s.today, more: 0 };
      t.more = Math.max(t.more, s.wanted - s.today);
      short.set(s.item, t);
    }
    if (short.size) continue;
    let written: Written;
    try {
      written = writePlan(save, req.live, planned, model, names);
    } catch (e) {
      // A plan that can't be written so Modeler's numbers match it isn't offered.
      if (process.env.OPTIMAL_SOLVE_DEBUG) console.error(profile.name, e);
      unavailable.push(profile.name);
      continue;
    }
    const sig = signatureOf(written);
    const same = made.find((m) => m.sig === sig);
    if (same) same.also.push(profile.name);
    else made.push({ profile, planned, written, also: [], sig });
  }
  if (short.size)
    return {
      ok: true,
      title: network.title,
      ready: false,
      lines: [],
      shortfalls: [...short]
        .map(([item, t]) => ({ item, name: name(item), today: t.today, more: t.more }))
        .sort((a, b) => b.more - a.more || (a.name < b.name ? -1 : 1)),
      openPorts: openPorts(prep, name),
    };
  if (!made.length)
    return { ok: true, title: network.title, ready: false, lines: failure(first!, name) };
  const base = made[0]!;
  if (
    made.every(
      (m) =>
        m.written.groups.length === 0 &&
        m.written.changed.length === 0 &&
        m.planned.taps.length === 0 &&
        m.planned.injections.length === 0,
    )
  )
    return {
      ok: true,
      title: network.title,
      ready: false,
      lines: [
        'Nothing to change: with these settings, the outpost is already the best plan.',
        ...(base.written.open.length
          ? wrap(
              'Only raw resources are missing here, for your miners: ',
              base.written.open.map((o) => `${name(o.item)} ${rate(o.rate)}`),
            )
          : []),
      ],
    };
  const lines: string[] = [];
  if (made.some((m) => m.also.length)) lines.push('Plans that came out the same share a row.');
  if (unavailable.length) lines.push(`Not possible here: ${unavailable.join(', ')}.`);
  return {
    ok: true,
    title: network.title,
    ready: true,
    lines,
    columns: ['Plan', 'Power', 'Machines', 'Raws', 'Build', 'Top raw changes'],
    plans: made.map((m) => ({
      name: m.profile.name,
      cells: cells(m, base, name),
      details: details(
        m.planned,
        m.written,
        params,
        name,
        (id) => machineName.get(id) ?? id,
        names,
      ),
    })),
  };
}

/** Input ports nothing feeds yet, by part: they may bring more without asking. */
function openPorts(prep: Prepared, name: (id: string) => string): string[] {
  const out = new Set<string>();
  for (const s of prep.shapes)
    for (const m of s.junction.makers)
      if (m.kind === 'port' && !m.fed && s.junction.item) out.add(name(s.junction.item));
  return [...out].sort();
}

/** What a plan builds and changes, to tell plans apart. */
function signatureOf(w: Written): string {
  const groups = w.groups.map((g) => `${g.recipe.id}:${g.usage.machines.toFixed(4)}`).sort();
  const changed = w.changed.map((c) => `#${c.i}:${c.to.toFixed(4)}`);
  const takes = [
    ...w.uses.map((u) => `${u.item}:${u.rate.toFixed(4)}`),
    ...w.imports.map((i) => `>${i.item}:${i.rate.toFixed(4)}`),
  ].sort();
  return [...groups, ...changed, ...takes].join(',');
}

interface Card {
  profile: Profile;
  planned: Planned;
  written: Written;
  also: string[];
  sig: string;
}

/** The whole Outpost after a plan: power drawn and made, machines, and what miners bring. */
function totals(c: Card) {
  const prep = c.planned.prepared;
  let used = 0;
  let makes = 0;
  let machines = 0;
  const power = (mw: number) => (mw >= 0 ? (used += mw) : (makes -= mw));
  for (const m of prep.network.machines) {
    const count = c.planned.counts.get(m.node) ?? m.count ?? 0;
    machines += count;
    power(m.recipe.powerMW * count);
  }
  for (const g of c.written.groups) {
    machines += g.usage.machines;
    power(g.usage.powerMW);
  }
  const raws = new Map<string, number>();
  for (const o of c.written.open) raws.set(o.item, (raws.get(o.item) ?? 0) + o.rate);
  return { used, makes, machines, raws, rawTotal: [...raws.values()].reduce((s, r) => s + r, 0) };
}

/** A plan's row: its name, then power, machines, raws, build and the raws that change most, against the first plan. */
function cells(m: Card, base: Card, name: (id: string) => string): string[] {
  const a = totals(m);
  const b = totals(base);
  const isBase = m === base;
  const pct = (x: number, y: number) => {
    if (isBase || y === 0) return '';
    const p = Math.round(((x - y) / Math.abs(y)) * 100);
    return p === 0 ? '' : ` (${p > 0 ? '+' : '−'}${Math.abs(p).toLocaleString('en-US')}%)`;
  };
  const whole = (x: number) => Math.round(x).toLocaleString('en-US');
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const changes = [...new Set([...a.raws.keys(), ...b.raws.keys()])]
    .map((item) => ({ item, d: (a.raws.get(item) ?? 0) - (b.raws.get(item) ?? 0) }))
    .filter((c) => Math.abs(c.d) >= 0.5)
    .sort((x, y) => Math.abs(y.d) - Math.abs(x.d) || (x.item < y.item ? -1 : 1))
    .slice(0, 2)
    .map((c) => `${name(c.item)} ${c.d > 0 ? '+' : '−'}${whole(Math.abs(c.d))}`);
  const w = m.written;
  const alternates = w.groups.filter((g) => g.recipe.alternate).length;
  const leftovers = w.sunk.length + w.leftovers.length;
  return [
    m.profile.name + (m.also.length ? ` = ${m.also.join(', ')}` : ''),
    `${whole(a.used)} MW${pct(a.used, b.used)}${a.makes >= 0.5 ? `, makes ${whole(a.makes)}` : ''}`,
    `${num(a.machines)}${pct(a.machines, b.machines)}`,
    a.rawTotal < 0.5
      ? 'none'
      : `${whole(a.rawTotal)}/min${pct(a.rawTotal, b.rawTotal)}, ${plural(a.raws.size, 'kind')}`,
    `${w.groups.length} new, ${w.changed.length} changed${leftovers ? `, ${plural(leftovers, 'leftover')}` : ''}${alternates ? `, ${plural(alternates, 'alt')}` : ''}`,
    isBase ? '–' : changes.length ? changes.join(', ') : 'same raws',
  ];
}

/**
 * `batch` and `cleanup`: a copy of the save with the batch's machines added
 * (Max 1, unlinked), the Splurgers tidied and the whole Outpost laid out.
 */
async function tidy(req: Request, save: Save, names: Names): Promise<Response> {
  const out: Save = JSON.parse(JSON.stringify(save)) as Save;
  let added: number[] = [];
  if (req.mode === 'batch') {
    const picks = JSON.parse(readFileSync(req.picks!, 'utf8')) as BatchPicks;
    const parts = chooseParts(picks, { ...req, items: req.items ?? [] });
    added = addBatch(out, req.outpost, parts);
  }
  // Leftovers (MA-5): each part left on an open output goes through a Splurger in the right-hand column.
  const gathered =
    req.splurgers === false
      ? []
      : gatherLeftovers(out, req.outpost, req.live, (name) => names.recipe.has(name));
  const t = req.splurgers === false ? { removed: 0, added: 0 } : tidySplurgers(out, req.outpost);
  const map = (i: number) => (t.renumber ? t.renumber[i]! : i);
  const o = map(req.outpost);
  // Modeler's numbers by node, under the new indexes.
  const live: Live = {
    nodes: req.live.nodes.flatMap((n) => (map(n.i) < 0 ? [] : [{ ...n, i: map(n.i) }])),
  };
  await layoutOutpost(out, o, {
    ...connectorsOf(out, live, names, req.window),
    mode: 'all',
    last: new Set(req.splurgers === false ? [] : leftoverSplurgers(out, o)),
  });
  if (!req.out) throw new Error('No output path for the new save.');
  writeFileSync(req.out, JSON.stringify(out));
  return {
    ok: true,
    ready: true,
    lines: [],
    save: req.out,
    nodes: out.Data.length,
    ...(t.renumber ? { renumber: t.renumber } : {}),
    added: added.map(map),
    splurgers: { removed: t.removed, added: t.added, gathered: gathered.length },
  };
}

/**
 * Connectors of the nodes in a save, as Modeler orders them: Modeler's own for
 * nodes it has (the live state), the recipe's for new recipe nodes, one in and
 * one out for a new Splurger, one in for a new AWESOME Sink.
 */
function connectorsOf(
  save: Save,
  live: Live,
  names: Names,
  window?: { width: number; height: number },
) {
  const known = new Map(
    live.nodes.map((n) => [n.i, { ins: n.in.map((c) => c.part), outs: n.out.map((c) => c.part) }]),
  );
  const parts = (i: number): { ins: (string | null)[]; outs: (string | null)[] } => {
    const k = known.get(i);
    if (k) return k;
    const n = save.Data[i]!;
    const r = names.recipe.get(n.Name);
    if (r) {
      const nameOf = (x: { item: string }) => names.itemName.get(x.item) ?? x.item;
      return {
        ins: r.inputs.map(nameOf),
        outs: r.outputs.filter((x) => x.item !== MW_ITEM_ID).map(nameOf),
      };
    }
    if (n.Name === 'AWESOME Sink') return { ins: [null], outs: [] };
    return { ins: [null], outs: [null] };
  };
  return {
    connectors: (i: number): Connectors => {
      const p = parts(i);
      return { ins: p.ins.length, outs: p.outs.length };
    },
    slotOf: (i: number, part: string, out: boolean) =>
      (out ? parts(i).outs : parts(i).ins).indexOf(part),
    // When the add-on doesn't say: Charles's canvas (3456×1408 window less the summary panel).
    window: window ?? { width: 3000, height: 1400 },
  };
}

function analyze(
  network: Network,
  params: Params,
  names: Names,
  name: (id: string) => string,
): Response {
  const needs = new Map<string, number>();
  const open = new Map<string, number>();
  let count = 0;
  for (const j of network.junctions) {
    // An open input: a connector something takes from, with nothing that links in, makes or brings its part.
    if (j.makers.length || j.ins.length || !j.item) continue;
    const t = j.takers.find(
      (m) => m.kind === 'machine' || m.kind === 'fixed' || m.kind === 'outPort',
    );
    if (!t) continue;
    const machine =
      t.kind === 'machine' ? network.machines.find((m) => m.node === t.node) : undefined;
    const amount = t.kind === 'machine' ? t.rate * (machine?.count ?? 0) : (t.rate ?? 0);
    if (amount <= EPS) continue;
    count++;
    const into = names.raw.has(j.item) ? open : needs;
    into.set(j.item, (into.get(j.item) ?? 0) + amount);
  }
  const spare = new Map<string, number>();
  const countOf = new Map(network.machines.map((m) => [m.node, m.count ?? 0]));
  for (const j of network.junctions) {
    if (j.takers.length || j.outs.length || !j.item) continue;
    const m = j.makers.find((x) => x.kind === 'machine' && x.k > 0);
    const flow = m?.kind === 'machine' ? m.rate * (countOf.get(m.node) ?? 0) : 0;
    if (flow > EPS) spare.set(j.item, (spare.get(j.item) ?? 0) + flow);
  }
  const ports = network.junctions.reduce(
    (n, j) => n + j.makers.filter((m) => m.kind === 'port').length,
    0,
  );
  const facts: Fact[] = [];
  const add = (label: string, rates: Map<string, number>) => {
    if (!rates.size) return;
    const all = [...rates]
      .sort((a, b) => b[1] - a[1] || (name(a[0]) < name(b[0]) ? -1 : 1))
      .map(([item, r]) => `${name(item)} ${num(r)}`);
    facts.push({ label, text: shortList(all, 3), ...(all.length > 3 ? { all } : {}) });
  };
  add('Needs', needs);
  add('Raws', open);
  add('Spare', spare);
  if (ports)
    facts.push({
      label: 'Ports',
      text: `${ports} input port${ports > 1 ? 's' : ''}, used as they are`,
    });
  const mine = network.machines.length;
  if (mine)
    facts.push({
      label: 'Machines',
      text: `${mine}${params.machines === 'scale' ? ' (generators and miners stay as is)' : ''}`,
    });
  if (network.skipped.length)
    facts.push({
      label: 'Skipped',
      text: shortList(network.skipped, 2),
      ...(network.skipped.length > 2 ? { all: network.skipped } : {}),
    });
  const ready = mine > 0 || count > 0;
  const lines = ready ? [] : ['Nothing to plan here: no machines or open inputs.'];
  return { ok: true, title: network.title, ready, lines, facts };
}

/** "a, b, c + 4 more". */
function shortList(items: readonly string[], n: number): string {
  return items.slice(0, n).join(', ') + (items.length > n ? ` + ${items.length - n} more` : '');
}

function details(
  planned: Planned,
  w: Written,
  params: Params,
  name: (id: string) => string,
  machine: (id: string) => string,
  names: Names,
): Details {
  const machines = w.groups.reduce((s, g) => s + g.usage.machines, 0);
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const chips: Details['chips'] = [
    w.groups.length
      ? { value: `+${num(machines)}`, label: `machines, ${plural(w.groups.length, 'recipe')}` }
      : { value: '0', label: 'new machines' },
  ];
  if (params.machines === 'scale' && planned.prepared.variable.size)
    chips.push({ value: String(w.changed.length), label: 'of yours changed' });
  if (w.needs) chips.push({ value: `${w.filled} / ${w.needs}`, label: 'inputs filled' });
  if (w.splurgers || w.sinks)
    chips.push({ value: `${w.splurgers} + ${w.sinks}`, label: 'Splurgers + Sinks' });
  let before = 0;
  let after = 0;
  for (const m of planned.prepared.network.machines) {
    before += m.recipe.powerMW * (m.count ?? 0);
    after += m.recipe.powerMW * (planned.counts.get(m.node) ?? m.count ?? 0);
  }
  for (const g of w.groups) after += g.usage.powerMW;
  const whole = (p: number) => Math.round(p).toLocaleString('en-US');
  const mw = (p: number) => (p >= 0 ? `${whole(p)} MW` : `makes ${whole(-p)} MW`);
  chips.push({ value: mw(after), label: `now ${mw(before)}` });

  const cards: Details['cards'] = [];
  const card = (title: string, unit: string, rows: { name: string; value: string }[]) => {
    if (rows.length) cards.push({ title, unit, rows });
  };
  const byRate = <T extends { rate: number }>(xs: readonly T[]) =>
    [...xs].sort((a, b) => b.rate - a.rate);
  card(
    'New machines',
    'count',
    [...w.groups]
      .sort((a, b) => b.usage.machines - a.usage.machines)
      .map((g) => ({
        name: `${names.recipeName.get(g.recipe.id) ?? g.usage.name} (${machine(g.usage.machine)})`,
        value: num(g.usage.machines),
      })),
  );
  const machineOf = new Map(planned.prepared.network.machines.map((m) => [m.node, m]));
  card(
    'Your machines',
    'count',
    [...w.changed]
      .sort((a, b) => Math.abs(b.to - (b.from ?? 0)) - Math.abs(a.to - (a.from ?? 0)) || a.i - b.i)
      .map((c) => ({
        name: `${c.name} (${machine(machineOf.get(c.i)!.recipe.machine)})`,
        value: `${c.from === undefined ? '?' : num(c.from)} → ${c.to <= EPS ? '0' : num(c.to)}`,
      })),
  );
  card('New input ports', '/min', [
    ...byRate(w.imports).map((i) => ({ name: name(i.item), value: num(i.rate) })),
    ...byRate(planned.portImports).map((p) => ({
      name: `${p.part} (existing port)`,
      value: `+${num(p.rate)}`,
    })),
  ]);
  card(
    'Raws for your miners',
    '/min',
    byRate(w.open).map((o) => ({
      name: `${name(o.item)}${o.port ? ' (new port)' : ''}`,
      value: num(o.rate),
    })),
  );
  card(
    'Spare used',
    '/min',
    byRate(w.uses).map((u) => ({
      name: `${name(u.item)} (${u.label})${u.partial ? ', part' : ''}`,
      value: num(u.rate),
    })),
  );
  card('Sinked / left unlinked', '/min', [
    ...byRate(w.sunk).map((s) => ({ name: `${name(s.item)} → Sink`, value: num(s.rate) })),
    ...byRate(w.leftovers).map((s) => ({ name: `${name(s.item)}, unlinked`, value: num(s.rate) })),
  ]);
  card(
    'Left open (nothing here makes it)',
    '/min',
    byRate(w.leftOpen).map((o) => ({ name: name(o.item), value: num(o.rate) })),
  );

  const notes: string[] = [];
  const made = Object.entries(params.shortfall)
    .filter(
      ([item, r]) =>
        r === 'make' &&
        planned.prepared.shapes.some((s) => s.junction.item === item && s.fed.length),
    )
    .map(([item]) => name(item));
  if (made.length) notes.push(`Made here instead of imported: ${made.sort().join(', ')}`);
  if (planned.forced.length)
    notes.push(`Provided parts used (can't be made here): ${planned.forced.map(name).join(', ')}`);
  if (planned.leftOut.size)
    notes.push(
      `Spare not used (fluids only whole): ${[...planned.leftOut]
        .map((id) => planned.prepared.network.junctions[id]!.part)
        .join(', ')}`,
    );
  for (const d of planned.result.diagnostics)
    if (d.severity === 'warning') notes.push(`Note: ${d.message}`);
  return { chips, cards, notes };
}

function failure(planned: Planned, name: (id: string) => string): string[] {
  const lines = ["Couldn't plan this with these settings."];
  const named = (id: string) =>
    isPseudo(id)
      ? (planned.prepared.network.junctions[Number(/\d+$/.exec(id)?.[0])]?.part ?? id)
      : name(id);
  for (const d of planned.result.diagnostics) {
    if (d.severity !== 'error') continue;
    if (d.code === 'unreachable')
      lines.push(
        `Can't make ${named(d.item)}${d.fixes.length ? `: allow ${d.fixes.slice(0, 3).join(', ')}` : ''}`,
      );
    else lines.push(d.message);
  }
  if (planned.result.diagnostics.some((d) => d.code === 'unreachable'))
    lines.push('Try alternate recipes or a higher tier.');
  return lines;
}

/** Every node inside the Outpost, nested ones included. */
function inside(save: Save, o: number): number[] {
  const out: number[] = [];
  save.Data.forEach((n, i) => {
    for (let p = n.Parent; p !== undefined; p = save.Data[p]?.Parent)
      if (p === o) return void out.push(i);
  });
  return out;
}

/** "Head: a, b, c" over as many lines as it takes, continuation lines indented. */
function wrap(head: string, items: readonly string[], tail = '', width = 110): string[] {
  const out: string[] = [];
  let line = head;
  items.forEach((item, k) => {
    const piece = item + (k < items.length - 1 ? ',' : tail);
    if (line.length + piece.length + 1 > width && line.trim() !== head.trim()) {
      out.push(line);
      line = '    ';
    }
    line += (line.endsWith(' ') ? '' : ' ') + piece;
  });
  out.push(line);
  return out;
}

/** A number for people: two decimals at most, three significant digits below 1. */
function num(n: number): string {
  const places = Math.abs(n) >= 1 ? 2 : Math.max(2, 2 - Math.floor(Math.log10(Math.abs(n) || 1)));
  const text = n.toLocaleString('en-US', { maximumFractionDigits: places, useGrouping: true });
  return text === '-0' ? '0' : text;
}

const rate = (r: number) => `${num(r)}/min`;

/** Max tier choices (T1 … T10, the highest dataset tier of each), the alternate recipes, as the web app offers them, and the raws. */
function options(model: Model, names: Names): Pick<Response, 'tiers' | 'alternates' | 'raws'> {
  const top = new Map<number, string>();
  for (const t of [...new Set(model.recipes.map((r) => r.tier))]
    .filter((t) => /^\d+-\d+$/.test(t) && t !== '0-0')
    .sort(compareTiers)) {
    const major = Number(t.split('-')[0]);
    if (major >= 1) top.set(major, t);
  }
  const machineName = new Map(model.machines.map((m) => [m.id, m.name]));
  return {
    tiers: [...top].map(([m, value]) => ({ value, label: `T${m}` })),
    alternates: model.recipes
      .filter((r) => r.alternate && r.source === 'dataset' && !r.heater)
      .map((r) => ({
        id: r.id,
        name: r.datasetName ?? r.name,
        machine: machineName.get(r.machine) ?? r.machine,
      }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    raws: [...names.raw]
      .map((id) => ({ id, name: names.itemName.get(id) ?? id }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
  };
}

/** A hash of this driver's code: saved results from another build are not used. */
function buildHash(): string {
  try {
    return createHash('sha256')
      .update(readFileSync(fileURLToPath(import.meta.url)))
      .digest('hex');
  } catch {
    return 'unknown';
  }
}

const [requestPath, responsePath] = process.argv.slice(2);
main([requestPath ?? ''])
  .then((res) => {
    saveCache?.();
    if (responsePath) writeFileSync(responsePath, JSON.stringify(res));
    else process.stdout.write(JSON.stringify(res));
  })
  .catch((e: unknown) => {
    saveCache?.();
    const res: Response = {
      ok: false,
      ready: false,
      lines: [],
      error: e instanceof Error ? (e.stack ?? e.message) : String(e),
    };
    if (responsePath) writeFileSync(responsePath, JSON.stringify(res));
    else process.stdout.write(JSON.stringify(res));
    process.exitCode = 1;
  });
