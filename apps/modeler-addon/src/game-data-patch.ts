/**
 * Modeler's recipe file for each SF+ mod version, as a patch on the game_data.json that
 * Satisfactory Modeler ships. The public release carries only these patches, never Modeler's
 * file: the installer builds each version's game_data.json from the user's own copy.
 *
 * A Modeler data file holds lists of named entries (Machines, MultiMachines, Parts, Recipes).
 * A patch names, per list, the entries to replace, the ones to add (after which entry) and the
 * ones to drop; everything else is the user's file as it is. A name can repeat (two heater
 * recipes do), so an entry's key is its name, then `#2`, `#3` for the later ones.
 */

type Entry = { Name: string } & Record<string, unknown>;
export type GameData = Record<string, Entry[]>;

export interface ListPatch {
  /** Entries replaced whole, by name. */
  set: Record<string, Entry>;
  /** New entries, each after the named entry (null: first). In list order. */
  add: [string | null, Entry][];
  drop: string[];
}

export interface GameDataPatch {
  /** SHA-256 of the Modeler file the patch was made against. */
  base: string;
  lists: Record<string, ListPatch>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function keys(list: Entry[]): string[] {
  const seen = new Map<string, number>();
  return list.map((e) => {
    const n = (seen.get(e.Name) ?? 0) + 1;
    seen.set(e.Name, n);
    return n === 1 ? e.Name : `${e.Name}#${n}`;
  });
}

export function makePatch(base: GameData, target: GameData, baseHash: string): GameDataPatch {
  if (!same(Object.keys(base), Object.keys(target))) throw new Error('top-level lists differ');
  const lists: Record<string, ListPatch> = {};
  for (const key of Object.keys(base)) {
    const from = base[key]!;
    const to = target[key]!;
    const fromKeys = keys(from);
    const toKeys = keys(to);
    const old = new Map(fromKeys.map((k, i) => [k, from[i]!]));
    const now = new Set(toKeys);
    // Kept entries stay in the base's order, so replacing in place is enough.
    if (
      !same(
        toKeys.filter((k) => old.has(k)),
        fromKeys.filter((k) => now.has(k)),
      )
    ) {
      throw new Error(`${key}: entries were reordered`);
    }
    const p: ListPatch = { set: {}, add: [], drop: fromKeys.filter((k) => !now.has(k)) };
    toKeys.forEach((k, i) => {
      const was = old.get(k);
      if (!was) p.add.push([i ? toKeys[i - 1]! : null, to[i]!]);
      else if (!same(was, to[i])) p.set[k] = to[i]!;
    });
    if (p.add.length || p.drop.length || Object.keys(p.set).length) lists[key] = p;
  }
  return { base: baseHash, lists };
}

export function applyPatch(base: GameData, patch: GameDataPatch): GameData {
  const out: GameData = {};
  for (const [key, entries] of Object.entries(base)) {
    const p = patch.lists[key];
    if (!p) {
      out[key] = entries;
      continue;
    }
    const drop = new Set(p.drop);
    const list: [string, Entry][] = [];
    keys(entries).forEach((k, i) => {
      if (!drop.has(k)) list.push([k, p.set[k] ?? entries[i]!]);
    });
    for (const [after, e] of p.add) {
      // New entries come in list order, so each one's predecessor is already placed; one the
      // user's file lacks puts it last.
      const at = after === null ? 0 : list.findIndex(([k]) => k === after) + 1 || list.length;
      list.splice(at, 0, [keys([...list.map(([, x]) => x), e]).at(-1)!, e]);
    }
    out[key] = list.map(([, e]) => e);
  }
  return out;
}

/** The file as Modeler gets it (the same text tools/game-data.ts writes). */
export const gameDataText = (data: unknown) => JSON.stringify(data, null, 1);
