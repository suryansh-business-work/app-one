/** The portals under test, read from their own `portal.json`: a new page or module is covered by itself. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');

export type Option = { value: string; label: string };
export type Field = {
  key: string; label: string; type: string; required?: boolean; options?: Option[]; optionList?: string;
  pattern?: string; module?: string; multiple?: boolean; search?: boolean; filter?: boolean; list?: boolean;
  defaultValue?: unknown; accept?: string[]; help?: string;
};
export type Module = {
  id: string; name: string; singular: string; titleField: string; unique?: string[][]; fields: Field[];
  owner?: string; writes?: 'api' | 'extension';
};
export type Section = {
  id: string; label: string; kind: 'overview' | 'module' | 'members' | 'events' | 'activity' | 'lists' | 'custom';
  module?: string; admin?: boolean;
};
export type Definition = {
  id: string; name: string; modules: Module[]; sections: Section[]; optionLists?: { id: string; options: Option[] }[];
};

const readJson = (file: string): unknown => JSON.parse(readFileSync(resolve(ROOT, file), 'utf8'));

/** The portals to test: the catalog's, or only those named in `E2E_PORTALS` (`crm,ecomm`). */
export function portalIds(): string[] {
  const all = (readJson('catalog/apps.json') as { apps: { id: string }[] }).apps.map((app) => app.id);
  const wanted = (process.env.E2E_PORTALS ?? '').split(/[\s,]+/).filter(Boolean);
  const unknown = wanted.filter((id) => !all.includes(id));
  if (unknown.length) throw new Error(`E2E_PORTALS names portals that do not exist: ${unknown.join(', ')}`);
  return wanted.length ? wanted : all;
}

/** A portal's definition, with the options of its organization lists filled in (as the engine does). */
export function definitionOf(id: string): Definition {
  const definition = readJson(`portals/${id}/portal.json`) as Definition;
  for (const module of definition.modules) {
    for (const field of module.fields) {
      const list = definition.optionLists?.find((l) => l.id === field.optionList);
      if (list) field.options = [...(field.options ?? []), ...list.options];
    }
  }
  return definition;
}

/** `PORTAL_BIN` / `PORTAL_WEB`: where the built servers and web apps are, `{id}` standing for the portal. */
export function builtFiles(id: string): { binary: string; web: string } {
  const at = (pattern: string) => resolve(ROOT, pattern.replaceAll('{id}', id));
  const exe = process.platform === 'win32' ? '.exe' : '';
  return {
    binary: at(process.env.PORTAL_BIN ?? `target/release/portal-{id}${exe}`),
    web: at(process.env.PORTAL_WEB ?? 'portals/{id}/web/dist'),
  };
}
