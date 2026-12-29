// Bundles src/driver.ts with Sat-Plus-Solver's packages into <out>/driver.mjs, with highs.wasm and
// each version's model.json and batch.json (the batch pop-up's table) beside it. Run `pnpm build:data`
// first. Usage (from apps/modeler-addon): pnpm bundle <version>..., e.g. pnpm bundle 2026.4.842 2026.4.651.
// The result is app\\optimal-solve in a Modeler folder: dist/app/optimal-solve here.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const out = join(here, '..', 'dist', 'app', 'optimal-solve');
const versions = process.argv.slice(2);
if (!versions.length) throw new Error('usage: pnpm bundle <version>...');
const require = createRequire(join(repo, 'package.json'));
const { build } = require('esbuild');
mkdirSync(out, { recursive: true });
await build({
  entryPoints: [join(here, '..', 'src', 'driver.ts')],
  outfile: join(out, 'driver.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  nodePaths: [join(repo, 'node_modules')],
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  legalComments: 'none',
  logLevel: 'warning',
});
const highs = createRequire(join(repo, 'packages', 'solver', 'package.json')).resolve('highs');
copyFileSync(join(dirname(highs), 'highs.wasm'), join(out, 'highs.wasm'));
// driver.mjs bundles ELK (EPL-2.0): its licence ships beside it.
const elk = createRequire(join(here, '..', 'package.json')).resolve('elkjs/package.json');
copyFileSync(join(dirname(elk), 'LICENSE.md'), join(out, 'ELK-LICENSE.md'));
// The batch pop-up's table depends only on the recipe data, the group list and the scoring code: kept while they are unchanged.
const keyOf = (v) =>
  createHash('sha256')
    .update(readFileSync(join(repo, 'data', 'generated', v, 'model.json')))
    .update(readFileSync(join(here, '..', 'src', 'batch.ts')))
    .update(readFileSync(join(here, '..', 'src', 'batch-groups.json')))
    .digest('hex');
const cached = new Map();
for (const v of versions) {
  try {
    const old = JSON.parse(readFileSync(join(out, 'models', v, 'batch.json'), 'utf8'));
    if (old.key === keyOf(v)) cached.set(v, old);
  } catch {
    // no cached picks for this version yet
  }
}
rmSync(join(out, 'models'), { recursive: true, force: true });
const runs = [];
for (const v of versions) {
  const dir = join(out, 'models', v);
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(repo, 'data', 'generated', v, 'model.json'), join(dir, 'model.json'));
  if (cached.has(v)) {
    writeFileSync(join(dir, 'batch.json'), JSON.stringify(cached.get(v)));
    continue;
  }
  const request = join(dir, 'picks-request.json');
  writeFileSync(
    request,
    JSON.stringify({
      mode: 'picks',
      version: v,
      model: join(dir, 'model.json'),
      picks: join(dir, 'batch.json'),
    }),
  );
  runs.push(
    new Promise((ok, fail) =>
      execFile(
        process.execPath,
        [join(out, 'driver.mjs'), request, join(dir, 'picks-response.json')],
        { maxBuffer: 1 << 26 },
        (e) => {
          rmSync(request);
          rmSync(join(dir, 'picks-response.json'), { force: true });
          if (e) return fail(e);
          const picks = JSON.parse(readFileSync(join(dir, 'batch.json'), 'utf8'));
          writeFileSync(join(dir, 'batch.json'), JSON.stringify({ key: keyOf(v), ...picks }));
          console.log(`batch picks for ${v}: ${picks.tiers.length} tiers`);
          ok();
        },
      ),
    ),
  );
}
await Promise.all(runs);
console.log(`driver bundled to ${out}`);
