/**
 * Pure helpers behind the world view's panels (PLAN M8): what each table
 * shows, computed from the world summary and the document, so they can be
 * tested without a browser.
 */
import { MW_ITEM_ID } from '@sps/data';
import { countText } from '@sps/graph';
import type { PowerSummary } from '@sps/solver';
import {
  factoryAncestors,
  groupAncestors,
  type LedgerRow,
  type Transport,
  type World,
} from '@sps/world';
import type { Catalog, WorldSummary } from '../solver/protocol';

/** Ledger scopes: the whole save, each group, each factory. */
export type LedgerScope = { kind: 'world' } | { kind: 'group' | 'factory'; id: string };

export const scopeKey = (s: LedgerScope) => (s.kind === 'world' ? 'world' : `${s.kind}:${s.id}`);

export function ledgerScopes(summary: WorldSummary): { scope: LedgerScope; label: string }[] {
  return [
    { scope: { kind: 'world' }, label: 'Whole save' },
    ...summary.groups.map((g) => ({
      scope: { kind: 'group', id: g.id } as LedgerScope,
      label: `Group: ${g.name}`,
    })),
    ...summary.factories.map((f) => ({
      scope: { kind: 'factory', id: f.id } as LedgerScope,
      label: `Factory: ${f.name}`,
    })),
  ];
}

/** The ledger of a scope; empty when the scope no longer exists. */
export function ledgerFor(summary: WorldSummary, scope: LedgerScope): LedgerRow[] {
  if (scope.kind === 'world') return summary.ledger;
  const xs = scope.kind === 'group' ? summary.groups : summary.factories;
  return xs.find((x) => x.id === scope.id)?.ledger ?? [];
}

/**
 * Spare and Stored per item in a ledger scope (A92): For links that links
 * leave untaken (which links or new consumers can use), and Kept, summed
 * over the scope's factories.
 */
export function splitFor(
  summary: WorldSummary,
  scope: LedgerScope,
): Map<string, { spare: number; stored: number }> {
  const ids =
    scope.kind === 'world'
      ? summary.factories.map((f) => f.id)
      : scope.kind === 'group'
        ? (summary.groups.find((g) => g.id === scope.id)?.factories ?? [])
        : [scope.id];
  const set = new Set(ids);
  const out = new Map<string, { spare: number; stored: number }>();
  for (const f of summary.factories)
    if (set.has(f.id))
      for (const t of f.targets ?? []) {
        const r = out.get(t.item) ?? { spare: 0, stored: 0 };
        out.set(t.item, { spare: r.spare + t.spare, stored: r.stored + t.kept });
      }
  return out;
}

/**
 * What a producer offers a new link of `item` (A92): its spare For links
 * rate of that item, out of its For links rate; undefined when it has no
 * such target.
 */
export function availableFrom(
  summary: WorldSummary | undefined,
  factoryId: string,
  item: string,
): { spare: number; forLinks: number } | undefined {
  const t = summary?.factories
    .find((f) => f.id === factoryId)
    ?.targets?.find((x) => x.item === item);
  return t ? { spare: t.spare, forLinks: t.forLinks } : undefined;
}

/**
 * What a producer has spare of `item` for a new link (DF-4), without making
 * more: its untaken For links rate for a target (A92), otherwise its
 * surplus, such as a byproduct. 0 when it has none.
 */
export function spareFrom(
  summary: WorldSummary | undefined,
  factoryId: string,
  item: string,
): number {
  const a = availableFrom(summary, factoryId, item);
  if (a) return a.spare;
  const f = summary?.factories.find((x) => x.id === factoryId);
  return f?.ledger.find((r) => r.item === item)?.surplus ?? 0;
}

/** A fixed rate that never asks the source for more: `spare` rounded down to 0.01/min (DF-4). */
export const fixedDefault = (spare: number): number => Math.floor(spare * 100 + 1e-9) / 100;

/** One row of the Spare tab (SC-1): what a factory makes of a part that nothing takes. */
export interface SpareRow {
  factory: string;
  item: string;
  /** Per minute, as a new link would take it (`fixedDefault`). */
  rate: number;
  /** A target's For links rate that no link takes (A92), or other surplus such as a byproduct. */
  kind: 'for-links' | 'surplus';
}

/**
 * The Spare tab (SC-1): per factory and part, what it has spare for a new
 * link, as the link editor offers it (A102): a target's untaken For links
 * rate, otherwise its surplus. Rows below 0.01/min are left out. Sorted by
 * factory name, then part name.
 */
export function spareRows(
  summary: WorldSummary,
  factoryName: (id: string) => string,
  itemName: (id: string) => string,
): SpareRow[] {
  const rows: SpareRow[] = [];
  for (const f of summary.factories) {
    const targets = new Set(f.targets?.map((t) => t.item));
    const add = (item: string, spare: number, kind: SpareRow['kind']) => {
      const rate = fixedDefault(spare);
      if (rate > 0 && item !== MW_ITEM_ID) rows.push({ factory: f.id, item, rate, kind });
    };
    for (const t of f.targets ?? []) add(t.item, t.spare, 'for-links');
    for (const r of f.ledger) if (!targets.has(r.item)) add(r.item, r.surplus, 'surplus');
  }
  const by = (a: string, b: string) => a.localeCompare(b);
  return rows.sort(
    (a, b) =>
      by(factoryName(a.factory), factoryName(b.factory)) ||
      by(a.factory, b.factory) ||
      by(itemName(a.item), itemName(b.item)) ||
      by(a.item, b.item),
  );
}

export interface PowerRow {
  /** `factory:<id>`, `group:<id>` or `total`. */
  key: string;
  label: string;
  power: PowerSummary;
}

/**
 * The power panel: one row per factory, then one per group (each the sum of
 * its factories, §P8.2), then the save total, which equals the sum of the
 * factory rows on the single grid (A8).
 */
export function powerRows(summary: WorldSummary): {
  factories: PowerRow[];
  groups: PowerRow[];
  total: PowerRow;
} {
  return {
    factories: summary.factories.map((f) => ({
      key: `factory:${f.id}`,
      label: f.name,
      power: f.power,
    })),
    groups: summary.groups.map((g) => ({ key: `group:${g.id}`, label: g.name, power: g.power })),
    total: { key: 'total', label: 'Whole save', power: summary.power },
  };
}

/**
 * World › outer group › … › parent factories › factory, as names. The groups
 * are the outermost parent's (a sub-factory shows inside its parent, A49);
 * unknown groups are skipped.
 */
export function breadcrumb(
  world: World,
  factoryId: string,
): { groups: string[]; parents: { id: string; name: string }[]; factory: string } {
  const f = world.factories.find((x) => x.id === factoryId);
  if (!f) return { groups: [], parents: [], factory: factoryId };
  const byId = new Map(world.factories.map((x) => [x.id, x]));
  const parents = factoryAncestors(world, factoryId)
    .reverse()
    .map((id) => ({ id, name: byId.get(id)!.name }));
  const top = parents.length ? byId.get(parents[0]!.id)! : f;
  const known = new Map(world.groups.map((g) => [g.id, g.name]));
  const chain =
    top.groupId !== undefined && known.has(top.groupId)
      ? [...groupAncestors(world, top.groupId).reverse(), top.groupId]
      : [];
  return { groups: chain.map((g) => known.get(g)!), parents, factory: f.name };
}

/** The transport tiers a link can pick for a kind, with their capacities. */
export function transportTiers(
  catalog: Pick<Catalog, 'belts' | 'pipes'>,
  kind: Transport,
): { tier: number; perMin: number }[] {
  if (kind === 'belt') return catalog.belts;
  if (kind === 'pipe') return catalog.pipes;
  return [];
}

/**
 * Belts or pipes a rate needs, `ceil(rate / capacity)` (§P8.2), as the world
 * layer counts them; `undefined` without a known capacity (train, truck,
 * drone and unspecified are labels only).
 */
export function carriersFor(
  catalog: Pick<Catalog, 'belts' | 'pipes'>,
  transport: { kind: Transport; tier?: number } | undefined,
  rate: number,
): number | undefined {
  if (!transport || transport.tier === undefined) return undefined;
  const capacity = transportTiers(catalog, transport.kind).find(
    (t) => t.tier === transport.tier,
  )?.perMin;
  if (!capacity) return undefined;
  return rate > 0 ? Math.ceil(rate / capacity - 1e-9) : 0;
}

/**
 * The parts a link out of `factoryId` lists first (UX-18): its products,
 * that is what it targets, exports or has spare, by id. Any other part is
 * under "Other…".
 */
export function productsOf(summary: WorldSummary | undefined, factoryId: string): string[] {
  const f = summary?.factories.find((x) => x.id === factoryId);
  if (!f) return [];
  return f.ledger
    .filter((r) => r.item !== 'mw' && (r.target > 1e-6 || r.exported > 1e-6 || r.surplus > 1e-6))
    .map((r) => r.item)
    .sort();
}

/** Items with any flow in the save, for the item trace picker. */
export function traceableItems(summary: WorldSummary): string[] {
  return summary.ledger.filter((r) => r.item !== 'mw').map((r) => r.item);
}

/** Σ over factories; a check the power panel's total is the factories' sum. */
export function sumPower(rows: readonly PowerRow[]): PowerSummary {
  return rows.reduce(
    (s, r) => ({
      consumptionMW: s.consumptionMW + r.power.consumptionMW,
      generationMW: s.generationMW + r.power.generationMW,
      netMW: s.netMW + r.power.netMW,
    }),
    { consumptionMW: 0, generationMW: 0, netMW: 0 },
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The world header's status chip (B4, UX-16, A75): the worst problem first,
 * then the rest. `status` picks the chip's colour: `infeasible` when a
 * factory failed or the single grid runs a deficit, `short` when a link runs
 * short or an import is unmet, `empty` when no factory has anything to do.
 */
export function worldStatus(summary: WorldSummary): { status: string; label: string } {
  const count = (s: string) => summary.factories.filter((f) => f.status === s).length;
  const failed = count('infeasible');
  const short = count('short');
  const unmet = summary.ledger.filter((r) => r.item !== 'mw' && r.unmet > 1e-6).length;
  const deficit = summary.power.deficitMW;
  const errors = [
    ...(failed ? [`${plural(failed, 'factory', 'factories')} failed`] : []),
    ...(deficit > 1e-6 ? [`Deficit ${countText(Math.ceil(deficit - 1e-6))} MW`] : []),
  ];
  const warnings = [
    ...(short ? [`${short} short`] : []),
    ...(unmet ? [plural(unmet, 'unmet import')] : []),
  ];
  const parts = [...errors, ...warnings];
  if (parts.length)
    return { status: errors.length ? 'infeasible' : 'short', label: parts.join(' · ') };
  if (summary.factories.every((f) => f.status === 'empty'))
    return { status: 'empty', label: 'World empty' };
  return { status: 'ok', label: 'World ok' };
}
