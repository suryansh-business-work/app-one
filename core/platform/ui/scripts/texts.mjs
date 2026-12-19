// Collects the English texts of the code for the translators (README, "Languages").
//
//   node ui/scripts/texts.mjs              the shared texts of ui and the engine's messages
//                                          -> portals/localization/server/src/ui-texts.json
//   node ui/scripts/texts.mjs crm hr       the texts of these portals' web apps and servers
//                                          -> portals/<id>/web/public/texts.json, which the portal's server announces
//   ... --check                            writes nothing; fails when a file is out of date
//
// A text is a plain string in `t('…')`, `msg('…')` or `tn(n, '…', '…')`. Server messages are the sentences given to
// `ApiError::…`, to field errors and to `Err(…)`.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

const files = (dir, wanted) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : [])
  .flatMap((e) => (e.isDirectory() ? files(join(dir, e.name), wanted) : wanted(e.name) ? [join(dir, e.name)] : []));

/** Code without the lines that are comments: a `t('…')` in a doc comment is an example. */
const code = (file) => readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l)).join('\n');

const ESCAPES = { n: '\n', t: '\t' };
const unescape = (s) => s.replace(/\\(?:u\{?([0-9a-fA-F]{1,6})\}?|\n\s*|(.))/g, (_, hex, c) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : c === undefined ? '' : ESCAPES[c] ?? c));

/** The string that starts at `at`, or null when something else stands there. */
function literal(text, at) {
  const found = /^\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\$]|\\.|\$(?!\{))*)`)/.exec(text.slice(at, at + 4000));
  if (!found) return null;
  return { value: unescape(found[1] ?? found[2] ?? found[3]), end: at + found[0].length };
}

/** Where the argument that starts at `at` ends (the comma after it), past brackets and strings. */
function argumentEnd(text, at) {
  let depth = 0;
  for (let i = at; i < text.length; i += 1) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') {
      for (i += 1; i < text.length && text[i] !== c; i += 1) if (text[i] === '\\') i += 1;
    } else if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) depth -= 1;
    else if (c === ',' && depth === 0) return i;
    if (depth < 0) return -1;
  }
  return -1;
}

function screenTexts(dir, problems) {
  const found = new Map();
  const add = (value, entry) => { if (value.trim()) found.set(value, entry); };
  for (const file of files(dir, (n) => /\.tsx?$/.test(n) && !/\.test\./.test(n))) {
    const text = code(file);
    const where = () => relative(root, file).replaceAll('\\', '/');
    for (const call of text.matchAll(/(?<![\w.$])(t|msg|tn)\(/g)) {
      const start = call.index + call[0].length;
      if (call[1] === 'tn') {
        const one = literal(text, argumentEnd(text, start) + 1);
        const other = one && literal(text, argumentEnd(text, one.end) + 1);
        if (other) add(other.value, [one.value, other.value]);
        else if (!/^\s*count: number/.test(text.slice(start))) problems.push(`${where()}: tn( needs two plain texts`);
        continue;
      }
      const one = literal(text, start);
      if (one && /^\s*\+/.test(text.slice(one.end))) problems.push(`${where()}: “${one.value}” + … cannot be translated; write one text with {{names}}`);
      else if (one) add(one.value, found.get(one.value) ?? one.value);
      else if (/^\s*`/.test(text.slice(start))) problems.push(`${where()}: a text with \${…} cannot be translated; use {{names}}`);
    }
  }
  return sorted(found);
}

const ERROR = /(ApiError::\w+\(|Self::new\(|\b(errors|fields|out)\.insert\(|\bErr\(|\b(bad|invalid|problem|field_error)\()/;
const NOT_SHOWN = /(^|[\\/])(mcp|it|tests?|testing)(\.rs$|[\\/])/;

function serverTexts(dir) {
  const found = new Map();
  for (const file of files(dir, (n) => n.endsWith('.rs')).filter((f) => !NOT_SHOWN.test(relative(dir, f)))) {
    const text = code(file).split('#[cfg(test)]')[0];
    for (const m of text.matchAll(/"((?:[^"\\]|\\[^])*)"/g)) {
      const value = unescape(m[1]);
      const sentence = /^[A-Z].*\s.*[.!?]$/s.test(value) && !value.includes('{');
      if (sentence && ERROR.test(text.slice(Math.max(0, m.index - 160), m.index))) found.set(value, value);
    }
  }
  return sorted(found);
}

const sorted = (found) => [...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, entry]) => entry);
const list = (name, entries) => `  "${name}": [${entries.map((e) => `\n    ${JSON.stringify(e)}`).join(',')}${entries.length ? '\n  ' : ''}]`;

const args = process.argv.slice(2);
const check = args.includes('--check');
const portals = args.filter((a) => a !== '--check');
const jobs = portals.length
  ? portals.map((id) => ({ web: `portals/${id}/web/src`, server: `portals/${id}/server/src`, to: `portals/${id}/web/public/texts.json` }))
  : [{ web: 'ui/src', server: 'engine/src', to: 'portals/localization/server/src/ui-texts.json' }];

let failed = false;
for (const { web, server, to } of jobs) {
  if (!existsSync(join(root, web))) {
    console.error(`There is no ${web}.`);
    process.exit(1);
  }
  const problems = [];
  const screen = screenTexts(join(root, web), problems);
  const known = new Set(screen.map((e) => (Array.isArray(e) ? e[1] : e)));
  const message = serverTexts(join(root, server)).filter((m) => !known.has(m));
  const next = `{\n${list('screen', screen)},\n${list('message', message)}\n}\n`;
  const file = join(root, to);
  const now = existsSync(file) ? readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : '';
  for (const p of problems) console.error(p);
  if (problems.length) failed = true;
  if (now === next) console.log(`${to}: ${screen.length + message.length} texts, up to date`);
  else if (check) {
    console.error(`${to} is out of date: run node ui/scripts/texts.mjs ${portals.join(' ')}`.trim());
    failed = true;
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, next);
    console.log(`${to}: ${screen.length + message.length} texts written`);
  }
}
if (failed) process.exit(1);
