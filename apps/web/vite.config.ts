import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/**
 * The workers load data/generated/<version>/model.json for each SF+ mod
 * version (A111); fail early with the fix when one is missing.
 */
function requireModel(): Plugin {
  return {
    name: 'sps:require-model',
    buildStart() {
      for (const v of readdirSync(join(ROOT, 'mod-versions'), { withFileTypes: true }))
        if (v.isDirectory() && !existsSync(join(ROOT, 'data', 'generated', v.name, 'model.json')))
          this.error(
            `data/generated/${v.name}/model.json is missing. Run \`pnpm build:data\` first.`,
          );
    },
  };
}

/** Hash of a package's code: its source files, tests left out, in path order. */
function codeHash(dir: string, extra = ''): string {
  const root = join(ROOT, dir);
  const h = createHash('sha256').update(extra);
  for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .sort())
    h.update(f).update(readFileSync(join(root, f)));
  return h.digest('hex').slice(0, 12);
}

/** The HiGHS release the solver runs on, which can change its plans as its code does. */
function highsVersion(): string {
  const pkg = join(ROOT, 'packages/solver/node_modules/highs/package.json');
  return (JSON.parse(readFileSync(pkg, 'utf8')) as { version: string }).version;
}

/** The build stamp shown in the File menu (R1): short commit SHA, or "local", and UTC date. */
const build = {
  sha: process.env.GITHUB_SHA?.slice(0, 7) ?? 'local',
  date: new Date().toISOString().slice(0, 10),
};

export default defineConfig({
  define: {
    // The layout cache (S3) and the saved solver caches (A90) start fresh when their code changes.
    __LAYOUT_CODE__: JSON.stringify(codeHash('packages/graph/src')),
    __SOLVER_CODE__: JSON.stringify(codeHash('packages/solver/src', `highs ${highsVersion()}`)),
    __BUILD__: JSON.stringify(build),
  },
  // Relative base so the build works under a GitHub Pages project path.
  base: './',
  plugins: [react(), requireModel()],
  // highs.mjs locates highs.wasm via import.meta.url; pre-bundling would break that in dev.
  optimizeDeps: { exclude: ['highs'] },
  worker: { format: 'es' },
  // Two pages from one build: the full planner, and simple mode at /simple/ (A72).
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        simple: resolve(import.meta.dirname, 'simple/index.html'),
      },
    },
  },
});
