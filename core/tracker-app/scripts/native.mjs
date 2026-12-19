// Makes sure the native part of get-windows is there before an installer is packed, and that it is the one that was checked.
// On Windows the package would fetch it from GitHub in an install script, outside the lock file: this project runs no
// install scripts, so it is fetched here and its sum is pinned. After an update of get-windows: look at what changed, then
// write the new sums down.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = join(dirname(fileURLToPath(import.meta.url)), '../node_modules/get-windows');
const { version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
const WINDOWS = 'napi-9-win32-unknown-x64';
const binding = join(folder, 'lib/binding');
const PARTS = {
  win32: { file: join(binding, WINDOWS, 'node-get-windows.node'), sum: 'f6099a122a261143b56a3f69f9eeab8836287eba7242243bec9b269f7e2fbf1f' },
  darwin: { file: join(folder, 'main'), sum: 'e10a3bce52f8f5322f4bab45e9ef9b440f0ac80d9a841cb4dd1bf7a4e6bde39f' },
};

async function fetchForWindows() {
  const answer = await fetch(`https://github.com/sindresorhus/get-windows/releases/download/v${version}/${WINDOWS}.tar.gz`);
  if (!answer.ok) throw new Error(`get-windows ${version} for Windows could not be fetched: ${answer.status}`);
  mkdirSync(binding, { recursive: true });
  const archive = `${WINDOWS}.tar.gz`;
  writeFileSync(join(binding, archive), Buffer.from(await answer.arrayBuffer()));
  // The tar of Windows itself: another one on the path may read `C:` as the name of a computer.
  execFileSync(join(process.env.SystemRoot, 'System32/tar.exe'), ['-xzf', archive], { cwd: binding, stdio: 'inherit' });
  rmSync(join(binding, archive));
}

const part = PARTS[process.platform];
if (part) {
  if (process.platform === 'win32' && !existsSync(part.file)) await fetchForWindows();
  const found = createHash('sha256').update(readFileSync(part.file)).digest('hex');
  if (found !== part.sum) throw new Error(`${part.file} is not the file that was checked: ${found}`);
  chmodSync(part.file, 0o755);
}
