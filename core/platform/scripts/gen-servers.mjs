// Generates the server crate of every catalog portal: portals/<id>/server (Cargo.toml + src/main.rs).
// Each one is only its definition plus the shared engine. Re-runnable: node scripts/gen-servers.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { apps } = JSON.parse(readFileSync(join(root, 'catalog/apps.json'), 'utf8'));

for (const app of apps) {
  const dir = join(root, 'portals', app.id, 'server');
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'Cargo.toml'), `[package]
name = "portal-${app.id}"
version = "0.1.0"
edition.workspace = true
publish.workspace = true
description = "dashapp.cloud ${app.name} portal: ${app.summary.replaceAll('"', "'")}"

[dependencies]
portal-engine = { path = "../../../engine" }
`);
  writeFileSync(join(dir, 'src/main.rs'), `//! The ${app.name} portal (${app.id}.dashapp.cloud). Its behaviour is its definition, \`../portal.json\`.

fn main() -> std::process::ExitCode {
    portal_engine::run(include_str!("../../portal.json"))
}
`);
}
console.log(`Generated ${apps.length} portal server crates.`);
