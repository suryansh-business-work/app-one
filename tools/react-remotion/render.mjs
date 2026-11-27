import {spawnSync} from 'node:child_process';
import {mkdirSync, readFileSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {projectSchema} from './src/schema.ts';

const root = path.dirname(fileURLToPath(import.meta.url));
const [directory = 'example', mode = 'render'] = process.argv.slice(2);
const project = path.resolve(directory);
const manifest = path.join(project, 'project.json');
const assets = path.join(project, 'assets');
const props = projectSchema.parse(JSON.parse(readFileSync(manifest, 'utf8')));
for (const step of props.steps) {
  for (const asset of [step.ios, step.android]) {
    if (!statSync(path.join(assets, asset)).isFile()) throw new Error('Missing screenshot: ' + asset);
  }
}
const cli = path.join(root, 'node_modules/@remotion/cli/remotion-cli.js');
function run(args) {
  const result = spawnSync(process.execPath, [cli, ...args, '--props=' + manifest, '--public-dir=' + assets],
    {cwd: root, stdio: 'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
if (mode === 'studio') {
  run(['studio', 'src/index.ts']);
} else if (mode === 'render') {
  const out = path.join(project, 'output');
  mkdirSync(out, {recursive: true});
  for (const id of ['Banner', 'AppStore', 'PlayStore']) {
    run(['still', 'src/index.ts', id, path.join(out, id + '.png')]);
  }
  run(['render', 'src/index.ts', 'Walkthrough', path.join(out, 'Walkthrough.mp4'), '--concurrency=2']);
} else {
  throw new Error('Expected render or studio');
}
