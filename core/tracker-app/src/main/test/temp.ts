import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

/** A folder that is gone after the test. */
export function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'time-tracker-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

/** Lets everything that is already on its way finish. */
export async function settle(): Promise<void> {
  for (let n = 0; n < 4; n += 1) await new Promise((done) => setImmediate(done));
}
