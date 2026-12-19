// `npm run dev` and `npm start`. Some terminals (the one of an editor that is itself made with Electron) set
// ELECTRON_RUN_AS_NODE, which would start Electron as plain Node.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
const program = join(dirname(createRequire(import.meta.url).resolve('electron-vite/package.json')), 'bin/electron-vite.js');
spawn(process.execPath, [program, ...process.argv.slice(2)], { stdio: 'inherit', env }).on('exit', (code) => {
  process.exitCode = code ?? 1;
});
