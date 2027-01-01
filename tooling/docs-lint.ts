/**
 * Docs and Plan lint: what goes stale between audits (design-doc-control).
 *
 *   pnpm docs-lint [--plan <todo.md>] [--completed <completed.md>]
 *
 * In the repo (also a test, docs-lint.test.ts): relative links in the docs and
 * READMEs point at files that exist. decisions.test.ts already checks decision
 * ids and § pointers across the repo. In the Plan (default
 * /mnt/project-files/todo.md, outside the repo, so only here): ids are used
 * once, no item is also in completed.md, and § references exist.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The repo's docs and READMEs, by path from the root. */
export function docFiles(root = ROOT): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
      const p = dir ? `${dir}/${e.name}` : e.name;
      if (
        e.isDirectory() &&
        !['node_modules', 'dist', '.git', 'generated', 'archive'].includes(e.name)
      )
        walk(p);
      else if (
        e.isFile() &&
        e.name.endsWith('.md') &&
        (p.startsWith('docs/') || e.name === 'README.md')
      )
        out.push(p);
    }
  };
  walk('');
  return out.sort();
}

/** Section ids of ARCHITECTURE.md: "P2", "P2.3", "T9.1". */
export function sections(root = ROOT): Set<string> {
  const text = readFileSync(join(root, 'docs', 'ARCHITECTURE.md'), 'utf8');
  return new Set([...text.matchAll(/^#{2,4} ([PT]\d+(?:\.\d+)*)\s/gm)].map((m) => m[1]!));
}

const SECTION_REF = /§([PT]\d+(?:\.\d+)*)/g;
/** Strips code spans and fenced blocks, where links and ids are examples. */
const prose = (text: string) => text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');

export function repoProblems(root = ROOT): string[] {
  const problems: string[] = [];
  for (const file of docFiles(root)) {
    const text = prose(readFileSync(join(root, file), 'utf8'));
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = decodeURI(m[1]!.split('#')[0]!);
      if (!target || /^[a-z]+:/i.test(target) || target.startsWith('/')) continue;
      if (!existsSync(join(root, dirname(file), target)))
        problems.push(`${file}: link to ${m[1]} finds no file`);
    }
  }
  return [...new Set(problems)];
}

/** Ids in the first column of a markdown table: "| MA-7 | ...". */
const tableIds = (text: string) =>
  [...text.matchAll(/^\| ([A-Z][A-Z0-9]*-\d+[a-z]?) \|/gm)].map((m) => m[1]!);

export function planProblems(plan: string, completed?: string, root = ROOT): string[] {
  const problems: string[] = [];
  const text = readFileSync(plan, 'utf8');
  const ids = tableIds(text);
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) problems.push(`Plan: ${id} is listed twice`);
    seen.add(id);
  }
  if (completed && existsSync(completed)) {
    const done = new Set(tableIds(readFileSync(completed, 'utf8')));
    for (const id of seen) if (done.has(id)) problems.push(`Plan: ${id} is also in completed.md`);
  }
  const known = sections(root);
  for (const m of prose(text).matchAll(SECTION_REF))
    if (!known.has(m[1]!)) problems.push(`Plan: §${m[1]} is not a section of ARCHITECTURE.md`);
  return [...new Set(problems)];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (name: string, fallback: string) => {
    const i = process.argv.indexOf(name);
    const value = i >= 0 ? process.argv[i + 1] : undefined;
    if (i >= 0 && (!value || value.startsWith('--'))) throw new Error(`${name} needs a file`);
    return value ?? fallback;
  };
  const plan = arg('--plan', '/mnt/project-files/todo.md');
  const completed = arg('--completed', join(dirname(plan), 'completed.md'));
  const problems = [
    ...repoProblems(),
    ...(existsSync(plan) ? planProblems(plan, completed) : [`(no Plan at ${plan}: not checked)`]),
  ];
  console.log(problems.length ? problems.join('\n') : 'Docs and Plan: nothing found.');
  console.log(`checked ${docFiles().length} docs in ${relative(process.cwd(), ROOT) || '.'}`);
  process.exitCode = problems.some((p) => !p.startsWith('(')) ? 1 : 0;
}
