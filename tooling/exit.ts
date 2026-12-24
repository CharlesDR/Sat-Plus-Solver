/**
 * Ends a CLI run: writes its output, then exits with its code. Writes to a
 * pipe are asynchronous in Node, so exiting straight after `write` cuts piped
 * output at the pipe's buffer (64 KB); this waits until both streams have
 * taken everything.
 */
export async function writeAndExit({
  code,
  stdout,
  stderr,
}: {
  code: number;
  stdout: string;
  stderr: string;
}): Promise<never> {
  // A reader that closed early (`| head`) is no reason to change the exit code.
  const flush = (stream: NodeJS.WriteStream, text: string) =>
    new Promise<void>((resolve) => stream.write(text, () => resolve()));
  await flush(process.stdout, stdout);
  await flush(process.stderr, stderr);
  process.exit(code);
}
