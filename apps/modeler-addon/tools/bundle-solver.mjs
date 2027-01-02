// Bundles src/driver.ts with Sat-Plus-Solver's packages into <out>/driver.mjs, with highs.wasm and
// install.mjs (the public release's install step, src/install.ts), each version's model.json, batch.json (the batch pop-up's table) and supply-costs.json (each plan
// profile's miner fluid costs, made by this build's driver every time) beside it. Run `pnpm build:data`
// first. Usage (from apps/modeler-addon): pnpm bundle <version>..., e.g. pnpm bundle 2026.4.842 2026.4.651.
// The result is app\\optimal-solve in a Modeler folder: dist/app/optimal-solve here.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
await build({
  entryPoints: [join(here, '..', 'src', 'install.ts')],
  outfile: join(out, 'install.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  legalComments: 'none',
  logLevel: 'warning',
});
const highs = createRequire(join(repo, 'packages', 'solver', 'package.json')).resolve('highs');
copyFileSync(join(dirname(highs), 'highs.wasm'), join(out, 'highs.wasm'));
// HiGHS (MIT) is bundled too.
copyFileSync(join(dirname(highs), '..', 'LICENSE'), join(out, 'HIGHS-LICENSE.txt'));
// driver.mjs bundles ELK (EPL-2.0): its licence ships beside it.
const elk = createRequire(join(here, '..', 'package.json')).resolve('elkjs/package.json');
copyFileSync(join(dirname(elk), 'LICENSE.md'), join(out, 'ELK-LICENSE.md'));
// The batch pop-up's table depends only on the recipe data, the group list and the scoring code (batch.ts and the
// solver it scores with): kept while they are unchanged.
const solverSrc = join(repo, 'packages', 'solver', 'src');
const solverFiles = readdirSync(solverSrc, { recursive: true })
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .sort();
const keyOf = (v) => {
  const h = createHash('sha256')
    .update(readFileSync(join(repo, 'data', 'generated', v, 'model.json')))
    .update(readFileSync(join(here, '..', 'src', 'batch.ts')))
    .update(readFileSync(join(here, '..', 'src', 'batch-groups.json')));
  for (const f of solverFiles) h.update(f).update(readFileSync(join(solverSrc, f)));
  return h.digest('hex');
};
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
/** Runs the bundled driver on one request; resolves once it has answered. */
const drive = (dir, name, request) =>
  new Promise((ok, fail) => {
    const path = join(dir, `${name}-request.json`);
    const answer = join(dir, `${name}-response.json`);
    writeFileSync(path, JSON.stringify(request));
    execFile(
      process.execPath,
      [join(out, 'driver.mjs'), path, answer],
      { maxBuffer: 1 << 26 },
      (e) => {
        rmSync(path);
        rmSync(answer, { force: true });
        if (e) fail(e);
        else ok();
      },
    );
  });
for (const v of versions) {
  const dir = join(out, 'models', v);
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(repo, 'data', 'generated', v, 'model.json'), join(dir, 'model.json'));
  const model = join(dir, 'model.json');
  runs.push(
    drive(dir, 'costs', {
      mode: 'costs',
      version: v,
      model,
      out: join(dir, 'supply-costs.json'),
    }).then(() => console.log(`supply costs for ${v}`)),
  );
  if (cached.has(v)) {
    writeFileSync(join(dir, 'batch.json'), JSON.stringify(cached.get(v)));
    continue;
  }
  runs.push(
    drive(dir, 'picks', { mode: 'picks', version: v, model, picks: join(dir, 'batch.json') }).then(
      () => {
        const picks = JSON.parse(readFileSync(join(dir, 'batch.json'), 'utf8'));
        writeFileSync(join(dir, 'batch.json'), JSON.stringify({ key: keyOf(v), ...picks }));
        console.log(`batch picks for ${v}: ${picks.tiers.length} tiers`);
      },
    ),
  );
}
await Promise.all(runs);
console.log(`driver bundled to ${out}`);
