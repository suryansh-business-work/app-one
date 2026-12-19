/** Reads a tool's JSON Schema for people: its parameters, and a call to copy. */
import { msg, t } from '@dashapp/platform-ui';
import type { Schema, Tool } from './api.ts';

export type Param = { name: string; type: string; required: boolean; description: string };

/** Follows `$ref` into `$defs`, and leaves the "or nothing" of an optional value out. */
function plain(schema: Schema, root: Schema, depth = 0): Schema {
  if (depth > 5) return {};
  const ref = schema.$ref?.startsWith('#/$defs/') ? root.$defs?.[schema.$ref.slice('#/$defs/'.length)] : undefined;
  if (ref) return { ...plain(ref, root, depth + 1), ...(schema.description ? { description: schema.description } : {}) };
  const real = schema.anyOf?.filter((s) => s.type !== 'null') ?? [];
  if (real.length === 1) return { ...plain(real[0]!, root, depth + 1), ...(schema.description ? { description: schema.description } : {}) };
  return schema;
}

const TYPES: Record<string, string> = { string: msg('text'), integer: msg('whole number'), number: msg('number'), boolean: msg('yes or no'), object: msg('object'), array: msg('list') };
const mainType = (s: Schema) => (Array.isArray(s.type) ? s.type.find((x) => x !== 'null') : s.type) ?? '';

export function typeText(schema: Schema, root: Schema): string {
  const s = plain(schema, root);
  if (s.enum) return s.enum.filter((v) => v !== null).map(String).join(', ');
  const type = mainType(s);
  if (type === 'array' && s.items) return t('list of {{what}}', { what: typeText(s.items, root) });
  return t(TYPES[type] ?? msg('any value'));
}

export function paramsOf(tool: Pick<Tool, 'inputSchema'>): Param[] {
  const root = tool.inputSchema;
  return Object.entries(root.properties ?? {})
    .map(([name, s]) => ({ name, type: typeText(s, root), required: root.required?.includes(name) ?? false, description: plain(s, root).description ?? '' }))
    .sort((a, b) => Number(b.required) - Number(a.required));
}

/** A JSON-RPC call of the tool with every value it needs, as a placeholder; `org` fills the organization. */
export function exampleCall(tool: Pick<Tool, 'name' | 'inputSchema'>, org: string): string {
  const root = tool.inputSchema;
  const value = (name: string): unknown => {
    if (name === 'org') return org;
    const s = plain(root.properties?.[name] ?? {}, root);
    if (s.enum) return s.enum[0];
    return { integer: 1, number: 1, boolean: false, object: {}, array: [] }[mainType(s)] ?? `<${name}>`;
  };
  const args = Object.fromEntries((root.required ?? []).map((name) => [name, value(name)]));
  return JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool.name, arguments: args } }, null, 2);
}
