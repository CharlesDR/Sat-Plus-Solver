/**
 * mod-versions/recipe-decisions.json: the standing calls on recipes new in the
 * mod files, read by tooling/mod-extract/added.py on every mod update. A rule
 * that can't match or says too little would be skipped there without a word.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { ROOT } from './build-data';

interface Rule {
  name?: string;
  machine?: string;
  class?: string;
  decision: string;
  tier?: string;
  why: string;
}

const { rules } = JSON.parse(
  readFileSync(join(ROOT, 'mod-versions', 'recipe-decisions.json'), 'utf8'),
) as { rules: Rule[] };

test.each(rules.map((r, i) => [i, r] as const))('rule %i is well formed', (_, rule) => {
  const fields = (['name', 'machine', 'class'] as const).filter((f) => rule[f] !== undefined);
  expect(fields.length).toBeGreaterThan(0);
  for (const f of fields) expect(() => new RegExp(rule[f]!)).not.toThrow();
  expect(['in', 'out', 'ask']).toContain(rule.decision);
  if (rule.decision === 'in') expect(rule.tier).toMatch(/^\d+-\d+$/);
  expect(rule.why.length).toBeGreaterThan(10);
});
