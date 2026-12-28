/**
 * docs/DECISIONS.md has one line per decision id, every id used as a tag
 * anywhere in the repo is one of them (DQ-1), and every § pointer anywhere in
 * the repo names a section of docs/ARCHITECTURE.md (A116).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { ROOT } from './build-data';

const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
const decisions = read('docs/DECISIONS.md');
const ids = [...decisions.matchAll(/^- \*\*([AR]\d+)\*\*/gm)].map((m) => m[1]!);
const number = (id: string) => Number(id.slice(1));

test('each decision has one line, in order, and the next free id is named', () => {
  for (const kind of ['A', 'R']) {
    const numbers = ids.filter((id) => id.startsWith(kind)).map(number);
    expect(numbers).toEqual([...new Set(numbers)].sort((a, b) => a - b));
  }
  const last = Math.max(...ids.filter((id) => id.startsWith('A')).map(number));
  expect(decisions).toContain(`The next free id is **A${last + 1}**`);
});

// CI's container runs as another user than the checkout's owner, which git refuses unless told.
const files = execFileSync(
  'git',
  ['-c', `safe.directory=${ROOT}`, 'ls-files', '--cached', '--others', '--exclude-standard'],
  { cwd: ROOT, encoding: 'utf8' },
)
  .split('\n')
  .filter(
    (f) =>
      /\.(ts|tsx|css|html|md|json|py|yml)$/.test(f) &&
      !/game_data\.json$|^fixtures\/|changes\.md$|^docs\/archive\//.test(f),
  );

test('every id used in the repo has its line', () => {
  expect(files).toContain('docs/ARCHITECTURE.md');
  const unknown = files.flatMap((f) =>
    [
      ...read(f)
        .replace(/The next free id.*/, '')
        .matchAll(/(?<![#\w-])A\d{1,3}(?![\w-])/g),
    ]
      .map((m) => m[0])
      .filter((id) => !ids.includes(id))
      .map((id) => `${f}: ${id}`),
  );
  expect(unknown).toEqual([]);
});

test('every section a pointer names exists', () => {
  const sections = new Set(
    [...read('docs/ARCHITECTURE.md').matchAll(/^#{2,3} ([PT]\d+(?:\.\d+)?) /gm)].map((m) => m[1]!),
  );
  expect(sections.size).toBeGreaterThan(0);
  const missing = files.flatMap((f) =>
    [...read(f).matchAll(/§([A-Z]?\d+(?:\.\d+)?)/g)]
      .map((m) => m[1]!)
      .filter((s) => !sections.has(s))
      .map((s) => `${f}: §${s}`),
  );
  expect(missing).toEqual([]);
});
