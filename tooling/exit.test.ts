import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const EXIT = fileURLToPath(new URL('./exit.ts', import.meta.url));

test('piped CLI output arrives whole, past the 64 KB pipe buffer (BF-4)', async () => {
  const size = 300_000;
  const script = `import { writeAndExit } from ${JSON.stringify(EXIT)};
await writeAndExit({ code: 3, stdout: 'x'.repeat(${size}), stderr: 'done\\n' });`;
  // execFile reads the child's output through pipes, as `| jq` would.
  const { code, stdout, stderr } = await new Promise<{
    code: number | null;
    stdout: string;
    stderr: string;
  }>((resolve) => {
    execFile(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', script],
      { maxBuffer: 10 * size },
      (err, stdout, stderr) =>
        resolve({ code: err ? ((err as { code?: number }).code ?? null) : 0, stdout, stderr }),
    );
  });
  expect(stderr).toBe('done\n');
  expect(stdout.length).toBe(size);
  expect(code).toBe(3);
});
