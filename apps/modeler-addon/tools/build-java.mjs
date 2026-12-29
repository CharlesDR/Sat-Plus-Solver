// Compiles the Java half of the add-on into dist/app/optimal-solver.jar (JDK 21: javac and jar on
// the PATH). It reaches Modeler only by reflection, so Modeler's jars are not needed to build it.
// Usage (from apps/modeler-addon): pnpm build:java
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const java = join(here, '..', 'java');
const classes = join(here, '..', 'dist', 'classes');
const jar = join(here, '..', 'dist', 'app', 'optimal-solver.jar');
const sources = readdirSync(join(java, 'sfplus', 'addon'))
  .filter((f) => f.endsWith('.java'))
  .map((f) => join(java, 'sfplus', 'addon', f));
rmSync(classes, { recursive: true, force: true });
mkdirSync(dirname(jar), { recursive: true });
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
run('javac', ['--release', '21', '-Xlint:all', '-Werror', '-d', classes, ...sources]);
run('jar', ['cfm', jar, join(java, 'MANIFEST.MF'), '-C', classes, '.']);
console.log(`built ${jar}`);
