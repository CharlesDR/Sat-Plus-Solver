/**
 * Writes a new mod version's parts list, `fixtures/parts/<version>.json` (AR-12),
 * from its built model, and prints what it gains or loses against the version
 * before. It never rewrites a list that exists: changing one needs Charles's OK,
 * as a golden fixture does (see parts-list.test.ts).
 *
 *   pnpm parts-list <version>     after `pnpm build:data`
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Model } from '@sps/data';
import { partTargets } from './all-parts';
import { generatedDir, modVersions, ROOT } from './build-data';

const version = process.argv[2];
const versions = modVersions();
if (!version || !versions.includes(version)) throw new Error(`usage: pnpm parts-list <version>`);
const file = join(ROOT, 'fixtures', 'parts', `${version}.json`);
if (existsSync(file)) throw new Error(`${file} exists; a change to it needs Charles's OK`);
const model = JSON.parse(readFileSync(join(generatedDir(version), 'model.json'), 'utf8')) as Model;
const parts = partTargets(model);
writeFileSync(file, JSON.stringify(parts, null, 2) + '\n');
const before = versions[versions.indexOf(version) - 1];
const old = before
  ? (JSON.parse(
      readFileSync(join(ROOT, 'fixtures', 'parts', `${before}.json`), 'utf8'),
    ) as string[])
  : [];
console.log(
  JSON.stringify({
    parts: parts.length,
    comparedWith: before,
    gained: parts.filter((p) => !old.includes(p)),
    lost: old.filter((p) => !parts.includes(p)),
  }),
);
