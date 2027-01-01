/**
 * The batch list sweep after a mod update: what BagelSolve's Add batch of parts
 * list (apps/modeler-addon/src/batch-groups.json) needs for a version. It
 * proposes nothing itself into the file: Charles places parts (MA-12).
 *
 *   pnpm batch-sweep [<version>] [--out <file.md>]     default: the newest version
 *
 * It lists parts no group or leftOut rule has, each with the first tier the rule
 * can make it and the group of that tier holding most of its inputs; parts listed
 * before the rule can make them (the test fails on those); parts listed that the
 * version no longer makes; parts whose first tier moved since the version before;
 * and, for the record, parts listed later than the rule allows.
 */
import { writeFileSync } from 'node:fs';
import { buildModel } from '@sps/data/build';
import { firstTiers, mainOutputRecipes, readBatchGroups, type BatchGroups } from './batch-tiers';
import { modVersions, readInputs } from './build-data';

const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const out = outAt >= 0 ? args[outAt + 1] : undefined;
const versions = modVersions();
const version = args.find((a, i) => !a.startsWith('--') && i !== outAt + 1) ?? versions.at(-1)!;
if (!versions.includes(version)) throw new Error(`unknown version ${version}`);

const model = (v: string) => buildModel(readInputs(v)).model!;
const groups: BatchGroups = readBatchGroups();
const m = model(version);
const first = firstTiers(m);
const main = mainOutputRecipes(m);
const name = (id: string) => m.items.find((i) => i.id === id)?.name ?? id;
const placed = new Map<string, { tier: number; group: string }>();
for (const t of groups.tiers)
  for (const g of t.groups) for (const p of g.parts) placed.set(p, { tier: t.tier, group: g.name });
const leftOut = new Set(groups.leftOut.flatMap((l) => l.parts));

/** The group in `tier` whose parts the part's earliest recipe uses most. */
function bestGroup(part: string, tier: number): string {
  const recipes = (main.get(part) ?? []).filter((r) => !r.alternate);
  const inputs = new Set((recipes[0] ?? main.get(part)![0]!).inputs.map((i) => i.item));
  const scored = (groups.tiers.find((t) => t.tier === tier)?.groups ?? [])
    .map((g) => ({ g: g.name, n: g.parts.filter((p) => inputs.has(p)).length }))
    .sort((a, b) => b.n - a.n);
  return scored[0]?.n ? scored[0].g : 'a new group';
}

const L: string[] = [`# Batch list sweep, SF+ ${version}`, ''];
const table = (head: string, rows: string[][]) =>
  rows.length
    ? [
        `| ${head.split('|').join(' | ')} |`,
        `|${head
          .split('|')
          .map(() => '---')
          .join('|')}|`,
        ...rows.map((r) => `| ${r.join(' | ')} |`),
        '',
      ]
    : ['None.', ''];

const missing = [...main.keys()].filter((p) => !placed.has(p) && !leftOut.has(p)).sort();
L.push(
  '## Not in the list',
  '',
  'Each needs a tier group or a `leftOut` reason (Charles picks). Proposed: the first tier the rule can make it, in the group of that tier holding most of its inputs.',
  '',
  ...table(
    'Part|First tier|Proposed group|Made by',
    missing.map((p) => {
      const t = first.get(p);
      return [
        name(p),
        t === undefined ? 'not makeable from standard recipes' : `T${t}`,
        t === undefined ? '-' : bestGroup(p, t),
        main
          .get(p)!
          .map((r) => r.name + (r.alternate ? ' (alternate)' : ''))
          .join(', '),
      ];
    }),
  ),
);

const early = [...placed].filter(([p, { tier }]) => tier < (first.get(p) ?? 0));
L.push(
  '## Listed before the rule can make them',
  '',
  'The batch test fails on these.',
  '',
  ...table(
    'Part|Listed|First tier|Group',
    early.map(([p, v]) => [name(p), `T${v.tier}`, `T${first.get(p)}`, v.group]),
  ),
);

const stale = [...placed.keys()].filter((p) => !main.has(p));
L.push(
  '## Listed but no longer made as a main output',
  '',
  ...table(
    'Part|Listed|Group',
    stale.map((p) => [name(p), `T${placed.get(p)!.tier}`, placed.get(p)!.group]),
  ),
);

const before = versions[versions.indexOf(version) - 1];
if (before && before !== versions[0]) {
  const was = firstTiers(model(before));
  const moved = [...main.keys()].filter((p) => was.get(p) !== first.get(p)).sort();
  L.push(
    `## First tier moved since ${before}`,
    '',
    ...table(
      `Part|${before}|${version}|Listed`,
      moved.map((p) => [
        name(p),
        was.has(p) ? `T${was.get(p)}` : '-',
        first.has(p) ? `T${first.get(p)}` : '-',
        placed.has(p) ? `T${placed.get(p)!.tier}` : 'not listed',
      ]),
    ),
  );
}

const late = [...placed].filter(([p, { tier }]) => first.has(p) && tier > first.get(p)!);
L.push(
  '## Listed later than the rule allows (for the record)',
  '',
  late.map(([p, v]) => `${name(p)} T${v.tier} (from T${first.get(p)})`).join(', ') || 'None.',
  '',
);

const text = L.join('\n');
if (out) writeFileSync(out, text);
else console.log(text);
console.log(
  JSON.stringify({ version, missing: missing.length, early: early.length, stale: stale.length }),
);
// Exit 1 when the list needs a change before the batch test can pass.
process.exitCode = missing.length || early.length ? 1 : 0;
