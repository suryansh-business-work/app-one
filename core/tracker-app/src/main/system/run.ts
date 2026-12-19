import { execFile } from 'node:child_process';

/** Runs a program of the system without a shell and gives what it printed. */
export type Run = (file: string, args: string[], timeoutMs?: number) => Promise<string>;

export const run: Run = (file, args, timeoutMs = 5000) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs, windowsHide: true, env: { ...process.env, LC_ALL: 'C.UTF-8' } }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });
