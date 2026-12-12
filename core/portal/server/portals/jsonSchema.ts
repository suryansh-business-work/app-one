import type { IndexDescription } from 'mongodb';
import type { FieldType, ModuleDef } from './types.ts';

/** Bump when the stored record shape changes; collections are revalidated and reindexed on next use. */
export const SCHEMA_VERSION = 1;

const NUMBER = ['int', 'long', 'double', 'decimal'];
const BSON: Record<FieldType, string | string[]> = {
  text: 'string', longtext: 'string', email: 'string', phone: 'string', url: 'string', select: 'string', date: 'string',
  number: NUMBER, currency: NUMBER, datetime: 'date', multiselect: 'array', tags: 'array', boolean: 'bool', secret: 'object',
};

const withNull = (type: string | string[]) => [...(Array.isArray(type) ? type : [type]), 'null'];

/**
 * MongoDB JSON Schema validation for a module (standards/DATABASE.md), matching the Zod schema in recordSchema.ts.
 * Built-in required fields are required; custom fields are typed but optional, so adding one never invalidates old records.
 */
export function buildValidator(module: ModuleDef): Record<string, unknown> {
  const properties: Record<string, unknown> = {
    createdAt: { bsonType: 'date' }, updatedAt: { bsonType: 'date' },
    createdBy: { bsonType: 'string' }, updatedBy: { bsonType: 'string' },
    version: { bsonType: ['int', 'long'], minimum: 1 },
    deletedAt: { bsonType: ['date', 'null'] },
  };
  const required = ['createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'version', 'deletedAt'];
  for (const field of module.fields) {
    const type = BSON[field.type];
    const strict = field.required && !field.custom;
    if (type === 'array') properties[field.key] = { bsonType: 'array', maxItems: 30, items: { bsonType: 'string' } };
    else if (type === 'object') properties[field.key] = { bsonType: strict ? 'object' : ['object', 'null'], required: ['enc', 'hint'] };
    else properties[field.key] = { bsonType: strict ? type : withNull(type) };
    if (strict) required.push(field.key);
  }
  return { $jsonSchema: { bsonType: 'object', required, properties } };
}

/** Indexes for the module's list, sort, filter and board queries, plus partial unique indexes over live records. */
export function buildIndexes(module: ModuleDef): IndexDescription[] {
  const indexes: IndexDescription[] = [
    { key: { deletedAt: 1, createdAt: -1 }, name: 'live_createdAt' },
    { key: { deletedAt: 1, updatedAt: -1 }, name: 'live_updatedAt' },
  ];
  const keys = new Set<string>([module.defaultSort.field, ...(module.boardField ? [module.boardField] : []), ...module.fields.filter((f) => f.filter).map((f) => f.key)]);
  for (const key of keys) {
    if (key !== 'createdAt' && key !== 'updatedAt') indexes.push({ key: { deletedAt: 1, [key]: 1 }, name: `live_${key}` });
  }
  for (const set of module.unique ?? []) {
    indexes.push({
      key: Object.fromEntries(set.map((key) => [key, 1])), name: `unique_${set.join('_')}`, unique: true,
      // Only live records must be unique, so a deleted record does not block re-creating it.
      partialFilterExpression: { deletedAt: { $type: 'null' } },
    });
  }
  return indexes;
}
