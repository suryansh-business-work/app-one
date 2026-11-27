#!/usr/bin/env node
// Runs MongoDB locally without Docker or admin rights: a single-node replica set, per standards/DATABASE.md.
// Usage: node scripts/local-mongo.mjs start|stop|status
// Downloads the latest production MongoDB server zip for Windows on first start and verifies its SHA-256.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MongoClient } from 'mongodb';

const HOME = path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), '.local', 'share'), 'standards-portal');
const DB_PATH = path.join(HOME, 'db');
const LOG_PATH = path.join(HOME, 'mongod.log');
const PORT = 27017;
const ADMIN_URI = `mongodb://127.0.0.1:${PORT}/?directConnection=true&serverSelectionTimeoutMS=2000`;

function log(message) {
  console.log(`[local-mongo] ${message}`);
}

function findMongod() {
  if (!fs.existsSync(HOME)) return null;
  const exe = process.platform === 'win32' ? 'mongod.exe' : 'mongod';
  const dirs = fs.readdirSync(HOME, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('mongodb-'))
    .map((entry) => entry.name)
    .sort()
    .reverse();
  for (const dir of dirs) {
    // The zip contains one top-level folder, so mongod is at mongodb-<version>/<folder>/bin.
    const candidates = [path.join(HOME, dir, 'bin', exe), ...fs.readdirSync(path.join(HOME, dir)).map((inner) => path.join(HOME, dir, inner, 'bin', exe))];
    const binary = candidates.find((candidate) => fs.existsSync(candidate));
    if (binary) return binary;
  }
  return null;
}

async function download() {
  if (process.platform !== 'win32') throw new Error('Automatic download supports Windows only. Install MongoDB and run it with --replSet rs0.');
  log('Looking up the latest MongoDB production release…');
  const catalog = await (await fetch('https://downloads.mongodb.org/full.json')).json();
  const release = catalog.versions.find((v) => v.production_release && !v.version.includes('-'));
  const build = release?.downloads.find((d) => d.target === 'windows' && d.arch === 'x86_64' && d.edition === 'base');
  if (!build?.archive?.url || !build.archive.sha256) throw new Error('No Windows build found in the MongoDB catalog');

  const url = new URL(build.archive.url);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.mongodb.org')) throw new Error(`Unexpected download host: ${url.hostname}`);
  fs.mkdirSync(HOME, { recursive: true });
  const zip = path.join(HOME, `mongodb-${release.version}.zip`);
  const sha256 = (data) => createHash('sha256').update(data).digest('hex');
  if (fs.existsSync(zip) && sha256(fs.readFileSync(zip)) === build.archive.sha256) {
    log(`Using the verified download already in ${HOME}`);
  } else {
    log(`Downloading MongoDB ${release.version} (about 500 MB)…`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Download failed: ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (sha256(bytes) !== build.archive.sha256) throw new Error('Checksum mismatch: the download is corrupt or was tampered with');
    fs.writeFileSync(zip, bytes);
  }

  fs.rmSync(path.join(HOME, `extract-${release.version}`), { recursive: true, force: true });
  const extractDir = path.join(HOME, `mongodb-${release.version}`);
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });
  // Use Windows' own bsdtar: it reads zip files, and Git Bash's GNU tar treats "C:" as a remote host.
  const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const result = spawnSync(tar, ['-xf', zip, '-C', extractDir], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error('Could not extract the MongoDB zip');
  fs.rmSync(zip, { force: true });
  log(`Installed MongoDB ${release.version} in ${HOME}`);
}

async function withClient(fn) {
  const client = new MongoClient(ADMIN_URI);
  try {
    await client.connect();
    return await fn(client.db('admin'));
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function isRunning() {
  return withClient(async (admin) => (await admin.command({ ping: 1 })).ok === 1).catch(() => false);
}

/** Polls `check` once a second until it returns true or the deadline passes. */
async function waitFor(check, label, deadline = Date.now() + 60_000) {
  if (await check()) return;
  if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}. See ${LOG_PATH}`);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  return waitFor(check, label, deadline);
}

async function ensureReplicaSet() {
  await withClient(async (admin) => {
    try {
      await admin.command({ replSetGetStatus: 1 });
    } catch (error) {
      if (error?.code !== 94) throw error; // 94 = NotYetInitialized
      log('Initiating replica set rs0…');
      await admin.command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${PORT}` }] } });
    }
  });
  await waitFor(
    () => withClient(async (admin) => (await admin.command({ hello: 1 })).isWritablePrimary === true).catch(() => false),
    'the replica set primary',
  );
}

async function start() {
  if (await isRunning()) {
    log(`MongoDB is already running on 127.0.0.1:${PORT}`);
  } else {
    let mongod = findMongod();
    if (!mongod) {
      await download();
      mongod = findMongod();
    }
    if (!mongod) throw new Error('mongod was not found after download');
    fs.mkdirSync(DB_PATH, { recursive: true });
    log(`Starting ${mongod}`);
    const child = spawn(mongod, ['--replSet', 'rs0', '--bind_ip', '127.0.0.1', '--port', String(PORT), '--dbpath', DB_PATH, '--logpath', LOG_PATH, '--logappend'], {
      detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.unref();
    await waitFor(isRunning, 'mongod to accept connections');
  }
  await ensureReplicaSet();
  log(`Ready: mongodb://127.0.0.1:${PORT}/standards-portal?replicaSet=rs0`);
}

async function stop() {
  if (!(await isRunning())) return log('MongoDB is not running');
  await withClient((admin) => admin.command({ shutdown: 1 })).catch(() => undefined); // The connection drops during shutdown.
  log('MongoDB stopped');
}

async function status() {
  log((await isRunning()) ? `Running on 127.0.0.1:${PORT}, data in ${DB_PATH}` : 'Not running');
}

const commands = { start, stop, status };
const command = commands[process.argv[2] ?? 'start'];
if (!command) {
  console.error('Usage: node scripts/local-mongo.mjs start|stop|status');
  process.exit(1);
}
try {
  await command();
} catch (error) {
  console.error(`[local-mongo] ${error.message}`);
  process.exit(1);
}
