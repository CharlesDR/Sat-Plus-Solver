/**
 * The repo half of `pnpm docs-lint`: relative links in the docs find their
 * files (design-doc-control). The Plan lives
 * outside the repo, so only the CLI checks it.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { planProblems, repoProblems } from './docs-lint';

test('relative links in the docs find their files', () => {
  expect(repoProblems()).toEqual([]);
});

test('the Plan check finds repeated ids, finished items and unknown sections', () => {
  const dir = mkdtempSync(join(tmpdir(), 'plan-'));
  // Built from parts so decisions.test.ts doesn't read it as a pointer.
  const unknown = '§' + 'P99';
  writeFileSync(
    join(dir, 'todo.md'),
    `| # | Item |\n|---|---|\n| MV-1 | see §P2.5 and ${unknown} |\n| MV-1 | again |\n| BF-2 | done |\n`,
  );
  writeFileSync(join(dir, 'completed.md'), '| # | Item |\n|---|---|\n| BF-2 | fixed |\n');
  expect(planProblems(join(dir, 'todo.md'), join(dir, 'completed.md'))).toEqual([
    'Plan: MV-1 is listed twice',
    'Plan: BF-2 is also in completed.md',
    `Plan: ${unknown} is not a section of ARCHITECTURE.md`,
  ]);
});
