import { MongoServerError, ObjectId, type Collection, type Document, type Filter as MongoFilter } from 'mongodb';
import { z } from 'zod';
import type { PublicUser } from '../auth.ts';
import { encryptSecret } from '../secrets.ts';
import { HttpError, parseInput } from '../validate.ts';
import { ensureModules, openPortalDb, type PortalDb } from './database.ts';
import { buildRecordSchema, prepareRecordInput, type InputValue } from './recordSchema.ts';
import { requirePortal, requireProject } from './project.ts';
import { modulesFor, readPortalSettings } from './settings.ts';
import { isArrayField, optionLabel, type ModuleDef, type ModuleField, type PortalDef } from './types.ts';

/** Field values are dynamic (from the module definition), so the document type is open beyond the system fields. */
export type RecordDoc = Document & { _id: ObjectId; createdAt: Date; updatedAt: Date; createdBy: string; updatedBy: string; version: number; deletedAt: Date | null };
export type SecretView = { saved: boolean; hint: string };
export type RecordValue = InputValue | SecretView;
export type RecordView = {
  id: string; version: number; createdAt: number; updatedAt: number; createdBy: string; updatedBy: string; deletedAt: number | null;
  values: Record<string, RecordValue>;
};
export type RecordPage = { items: RecordView[]; total: number; page: number; pageSize: number };
export type BoardColumn = { value: string; label: string; total: number; items: RecordView[] };
export type ModuleContext = { portal: PortalDef; module: ModuleDef; target: PortalDb; collection: Collection<RecordDoc> };

const DUPLICATE_KEY = 11000;
const PAGE_SIZES = new Set([10, 25, 50, 100]);
const BOARD_LIMIT = 50;
const OTHER = '__other';
const SORTABLE_SYSTEM = new Set(['createdAt', 'updatedAt']);

/** Opens the app's portal database and the module's collection, creating or updating it from the definition first. */
export async function moduleContext(appId: string, portalId: string, moduleId: string): Promise<ModuleContext> {
  requireProject(appId);
  const portal = requirePortal(portalId);
  const module = modulesFor(portal, await readPortalSettings(appId, portalId)).find((item) => item.id === moduleId);
  if (!module) throw new HttpError(404, `${portal.name} has no "${moduleId}" module`);
  const target = await openPortalDb(appId, portalId);
  await ensureModules(target, [module]);
  return { portal, module, target, collection: target.db.collection<RecordDoc>(module.id) };
}

function hintOf(secret: string): string {
  return secret.length > 8 ? `…${secret.slice(-4)}` : '…';
}

function viewValue(field: ModuleField, stored: unknown): RecordValue {
  if (field.type === 'secret') {
    const secret = stored as { hint?: string } | null | undefined;
    return { saved: !!secret, hint: secret?.hint ?? '' };
  }
  if (stored instanceof Date) return stored.toISOString();
  if (isArrayField(field)) return Array.isArray(stored) ? stored.filter((item): item is string => typeof item === 'string') : [];
  if (field.type === 'boolean') return stored === true;
  return typeof stored === 'string' || typeof stored === 'number' ? stored : null;
}

export function toView(module: ModuleDef, doc: RecordDoc): RecordView {
  return {
    id: doc._id.toHexString(), version: doc.version, createdAt: doc.createdAt.getTime(), updatedAt: doc.updatedAt.getTime(),
    createdBy: doc.createdBy, updatedBy: doc.updatedBy, deletedAt: doc.deletedAt ? doc.deletedAt.getTime() : null,
    values: Object.fromEntries(module.fields.map((field) => [field.key, viewValue(field, doc[field.key])])),
  };
}

/** Converts validated values to stored types: datetimes become Dates, secrets are encrypted (blank keeps the saved one). */
function toStorage(fields: ModuleField[], values: Record<string, InputValue>, mode: 'create' | 'update'): Record<string, unknown> {
  const stored: Record<string, unknown> = {};
  for (const field of fields) {
    const value = values[field.key] ?? null;
    if (field.type === 'secret') {
      if (typeof value === 'string' && value !== '') stored[field.key] = { enc: encryptSecret(value), hint: hintOf(value) };
      else if (mode === 'create') stored[field.key] = null;
    } else if (field.type === 'datetime') stored[field.key] = typeof value === 'string' ? new Date(value) : null;
    else stored[field.key] = value;
  }
  return stored;
}

function parseValues(module: ModuleDef, body: unknown, mode: 'create' | 'update'): { fields: ModuleField[]; values: Record<string, InputValue> } {
  const raw = (body as { values?: unknown } | null)?.values;
  const prepared = prepareRecordInput(module.fields, mode, raw);
  return { fields: prepared.fields, values: parseInput(buildRecordSchema(prepared.fields, mode), prepared.input) };
}

function duplicateError(module: ModuleDef, error: unknown): never {
  if (!(error instanceof MongoServerError && error.code === DUPLICATE_KEY)) throw error;
  const keys = Object.keys((error.keyPattern as Record<string, unknown> | undefined) ?? {});
  const labels = keys.map((key) => module.fields.find((field) => field.key === key)?.label.toLowerCase() ?? key);
  throw new HttpError(409, `${keys[0] ?? 'input'}: Another ${module.singular.toLowerCase()} already uses this ${labels.join(' and ') || 'value'}`);
}

function objectId(id: string): ObjectId {
  if (!ObjectId.isValid(id)) throw new HttpError(404, 'Record not found');
  return new ObjectId(id);
}

const escapeRegex = (value: string) => value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/** Search, filters (f.<field>=a,b) and the live/deleted switch, shared by the table and the board. */
function buildFilter(module: ModuleDef, params: URLSearchParams, skipField?: string): MongoFilter<RecordDoc> {
  const filter: Record<string, unknown> = { deletedAt: params.get('deleted') === '1' ? { $ne: null } : null };
  for (const field of module.fields.filter((f) => (f.filter || f.key === module.boardField) && f.key !== skipField)) {
    const raw = params.get(`f.${field.key}`);
    if (!raw) continue;
    if (field.type === 'boolean') filter[field.key] = raw === 'true';
    else filter[field.key] = { $in: raw.split(',').filter(Boolean).slice(0, 30) };
  }
  const query = (params.get('q') ?? '').trim().slice(0, 100);
  const searchable = module.fields.filter((field) => field.search);
  if (query && searchable.length) filter.$or = searchable.map((field) => ({ [field.key]: { $regex: escapeRegex(query), $options: 'i' } }));
  return filter as MongoFilter<RecordDoc>;
}

export async function listRecords(context: ModuleContext, params: URLSearchParams): Promise<RecordPage> {
  const { module, collection } = context;
  const pageSize = PAGE_SIZES.has(Number(params.get('pageSize'))) ? Number(params.get('pageSize')) : 25;
  const page = z.coerce.number().int().min(1).max(10_000).catch(1).parse(params.get('page') ?? 1);
  const sortable = module.fields.some((field) => field.key === params.get('sort') && !isArrayField(field) && field.type !== 'secret' && field.type !== 'longtext');
  const sort = sortable || SORTABLE_SYSTEM.has(params.get('sort') ?? '') ? (params.get('sort') ?? '') : module.defaultSort.field;
  let dir: 1 | -1 = module.defaultSort.dir === 'asc' ? 1 : -1;
  if (params.has('dir')) dir = params.get('dir') === 'asc' ? 1 : -1;
  const filter = buildFilter(module, params);
  const [docs, total] = await Promise.all([
    collection.find(filter).sort({ [sort]: dir, _id: dir }).skip((page - 1) * pageSize).limit(pageSize).toArray(),
    collection.countDocuments(filter),
  ]);
  return { items: docs.map((doc) => toView(module, doc)), total, page, pageSize };
}

/** Board columns: one per option of the board field (most recently updated first), plus "Other" for unknown values. */
export async function boardRecords(context: ModuleContext, params: URLSearchParams): Promise<{ field: string; columns: BoardColumn[] }> {
  const { module, collection } = context;
  const field = module.fields.find((item) => item.key === module.boardField);
  if (!field?.options) throw new HttpError(400, `${module.name} has no board view`);
  const known = field.options.map((option) => option.value);
  const groups = await collection.aggregate<{ _id: string; total: number; items: RecordDoc[] }>([
    { $match: buildFilter(module, params, field.key) },
    { $group: { _id: { $cond: [{ $in: [`$${field.key}`, known] }, `$${field.key}`, OTHER] }, total: { $sum: 1 }, items: { $topN: { n: BOARD_LIMIT, sortBy: { updatedAt: -1 }, output: '$$ROOT' } } } },
  ]).toArray();
  const columns = [...known, OTHER].map((value) => {
    const group = groups.find((item) => item._id === value);
    return { value, label: value === OTHER ? 'Other' : optionLabel(field, value), total: group?.total ?? 0, items: (group?.items ?? []).map((doc) => toView(module, doc)) };
  });
  return { field: field.key, columns: columns.filter((column) => column.value !== OTHER || column.total > 0) };
}

export async function createRecord(context: ModuleContext, body: unknown, user: PublicUser): Promise<RecordView> {
  const { module, collection } = context;
  const { fields, values } = parseValues(module, body, 'create');
  const now = new Date();
  const doc = { _id: new ObjectId(), ...toStorage(fields, values, 'create'), createdAt: now, updatedAt: now, createdBy: user.email, updatedBy: user.email, version: 1, deletedAt: null } as RecordDoc;
  await collection.insertOne(doc).catch((error: unknown) => duplicateError(module, error));
  return toView(module, doc);
}

/** Partial update with optimistic concurrency: the client sends the version it edited; a newer version means a conflict. */
export async function updateRecord(context: ModuleContext, id: string, body: unknown, user: PublicUser): Promise<RecordView> {
  const { module, collection } = context;
  const { version } = parseInput(z.object({ version: z.number().int().min(1) }), body);
  const { fields, values } = parseValues(module, body, 'update');
  const _id = objectId(id);
  const updated = await collection.findOneAndUpdate(
    { _id, version, deletedAt: null },
    { $set: { ...toStorage(fields, values, 'update'), updatedAt: new Date(), updatedBy: user.email }, $inc: { version: 1 } },
    { returnDocument: 'after' },
  ).catch((error: unknown) => duplicateError(module, error));
  if (updated) return toView(module, updated);
  const current = await collection.findOne({ _id });
  if (!current || current.deletedAt) throw new HttpError(404, `This ${module.singular.toLowerCase()} was deleted`);
  throw new HttpError(409, `${current.updatedBy} changed this ${module.singular.toLowerCase()} after you opened it. Reload to see their version.`);
}

/** Soft delete (standards/DATABASE.md): the record stays recoverable from the Deleted view. */
export async function setDeleted(context: ModuleContext, id: string, deleted: boolean, user: PublicUser): Promise<RecordView> {
  const { module, collection } = context;
  const updated = await collection.findOneAndUpdate(
    { _id: objectId(id), deletedAt: deleted ? null : { $ne: null } },
    { $set: { deletedAt: deleted ? new Date() : null, updatedAt: new Date(), updatedBy: user.email }, $inc: { version: 1 } },
    { returnDocument: 'after' },
  ).catch((error: unknown) => duplicateError(module, error));
  if (!updated) throw new HttpError(404, `${module.singular} not found`);
  return toView(module, updated);
}
