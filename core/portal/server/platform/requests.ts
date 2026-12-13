/**
 * Integration requests: members of an organization ask for a provider the Integrations portal does not have yet. The
 * portal publishes `integrations.requests.created|updated|deleted`; the super-admin collects them here from every
 * organization and answers with `superadmin.integration-request.updated` (`data: { id, status, response }`).
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { GROUPS } from '../catalog/index.ts';
import { getDb } from '../db.ts';
import { HttpError, parseInput } from '../validate.ts';
import { queueEvent } from './events.ts';

export const REQUEST_EVENTS = ['integrations.requests.created', 'integrations.requests.updated', 'integrations.requests.deleted'] as const;
export const ANSWER_EVENT = 'superadmin.integration-request.updated';
export const STATUSES = ['requested', 'planned', 'in-progress', 'added', 'declined'] as const;
export type RequestStatus = (typeof STATUSES)[number];
const SOURCE = 'integrations';
const ORG_SLUG = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;

export type RequestDoc = {
  _id: string; orgId: string; recordId: string; title: string; group: string; website: string; details: string; status: RequestStatus;
  requestedBy: string; response: string; createdAt: Date; updatedAt: Date; deletedAt?: Date;
  /** occurredAt of the newest portal event applied, so older events arriving late are ignored. */
  eventAt?: Date;
  /** When the super-admin last set the status; portal events older than this do not overwrite status or response. */
  statusSetAt?: Date;
};

export type RequestEvent = {
  kind: 'created' | 'updated' | 'deleted'; orgId: string; recordId: string; occurredAt: Date; actor: string;
  values: { title: string; group: string; website: string; details: string; status: RequestStatus; requestedBy: string; response: string };
};

const requests = () => getDb().collection<RequestDoc>('integrationRequests');
// Read directly, not through tenants.ts: tenants imports events.ts, which imports this module.
const orgNames = () => getDb().collection<{ _id: string; name: string }>('platformOrgs');

const str = (max: number) => z.preprocess((value) => (typeof value === 'string' ? value.trim() : value ?? ''), z.string().max(max)).catch('');
const valuesSchema = z.object({
  title: str(200), group: str(40), website: str(500), details: str(5000), requestedBy: str(254), response: str(5000),
  status: z.enum(STATUSES).catch('requested'),
});

/** Checks an event from the queue. Throws (and the message goes to the dead-letter queue) when it is not a valid request event. */
export function parseRequestEvent(routingKey: string, body: unknown): RequestEvent {
  if (!body || typeof body !== 'object') throw new Error('not a JSON object');
  const e = body as Record<string, unknown>;
  const type = typeof e.type === 'string' ? e.type : '';
  const source = typeof e.source === 'string' ? e.source : '';
  if (type !== routingKey) throw new Error(`type ${type} does not match routing key ${routingKey}`);
  if (source !== SOURCE || !type.startsWith(`${source}.`)) throw new Error(`unexpected source ${source}`);
  if (!(REQUEST_EVENTS as readonly string[]).includes(type)) throw new Error(`not a request event: ${type}`);
  const orgId = typeof e.orgId === 'string' ? e.orgId : '';
  if (!ORG_SLUG.test(orgId)) throw new Error(`invalid orgId ${orgId}`);
  const data = e.data && typeof e.data === 'object' ? (e.data as Record<string, unknown>) : {};
  const recordId = typeof data.id === 'string' ? data.id : '';
  if (!recordId || recordId.length > 200 || recordId.includes('/')) throw new Error('missing data.id');
  const occurredAt = new Date(typeof e.occurredAt === 'string' ? e.occurredAt : '');
  if (Number.isNaN(occurredAt.getTime())) throw new Error('invalid occurredAt');
  const values = valuesSchema.parse(data.values && typeof data.values === 'object' ? data.values : {});
  if (!values.title && type !== 'integrations.requests.deleted') throw new Error('request without a title');
  return { kind: type.slice(type.lastIndexOf('.') + 1) as RequestEvent['kind'], orgId, recordId, occurredAt, actor: typeof e.actor === 'string' ? e.actor : '', values };
}

/** Stores a portal event. Idempotent: replays and late, older events change nothing. */
export async function applyRequestEvent(event: RequestEvent): Promise<void> {
  const _id = `${event.orgId}:${event.recordId}`;
  const existing = await requests().findOne({ _id });
  if (existing?.eventAt && existing.eventAt > event.occurredAt) return;
  if (event.kind === 'deleted') {
    if (existing) await requests().updateOne({ _id }, { $set: { deletedAt: event.occurredAt, eventAt: event.occurredAt, updatedAt: new Date() } });
    return;
  }
  const { title, group, website, details, requestedBy, status, response } = event.values;
  const keepAnswer = existing?.statusSetAt !== undefined && event.occurredAt < existing.statusSetAt;
  await requests().updateOne(
    { _id },
    {
      $set: {
        title, group, website, details, requestedBy: requestedBy || existing?.requestedBy || event.actor, eventAt: event.occurredAt, updatedAt: new Date(),
        ...(keepAnswer ? {} : { status, response }),
      },
      $setOnInsert: { orgId: event.orgId, recordId: event.recordId, createdAt: event.occurredAt },
      $unset: { deletedAt: '' },
    },
    { upsert: true },
  );
}

export type RequestView = Omit<RequestDoc, '_id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'eventAt' | 'statusSetAt'> & { id: string; orgName: string; createdAt: number; updatedAt: number };

/** Every open request, newest first, with the organization's name. */
export async function listRequests(): Promise<RequestView[]> {
  const docs = await requests().find({ deletedAt: { $exists: false } }).sort({ createdAt: -1 }).limit(2000).toArray();
  const names = new Map((await orgNames().find({}, { projection: { name: 1 } }).toArray()).map((org) => [org._id, org.name]));
  return docs.map(({ _id, createdAt, updatedAt, deletedAt: _deleted, eventAt: _event, statusSetAt: _set, ...rest }) => ({
    ...rest, id: _id, orgName: rest.orgId ? names.get(rest.orgId) ?? rest.orgId : 'Super-admin', createdAt: createdAt.getTime(), updatedAt: updatedAt.getTime(),
  }));
}

export async function requestSummary(): Promise<{ requested: number }> {
  return { requested: await requests().countDocuments({ status: 'requested', deletedAt: { $exists: false } }) };
}

const answerSchema = z.object({ status: z.enum(STATUSES), response: z.string().trim().max(5000).default('') });

/** The super-admin's answer, saved here and sent to the organization's portal. */
export async function answerRequest(id: string, body: unknown, actor: string): Promise<RequestView> {
  const input = parseInput(answerSchema, body);
  const now = new Date();
  const doc = await requests().findOneAndUpdate(
    { _id: id, deletedAt: { $exists: false } },
    { $set: { status: input.status, response: input.response, statusSetAt: now, updatedAt: now } },
    { returnDocument: 'after' },
  );
  if (!doc) throw new HttpError(404, 'Request not found');
  if (doc.orgId) await queueEvent(ANSWER_EVENT, doc.orgId, actor, { id: doc.recordId, status: input.status, response: input.response });
  return (await listRequests()).find((item) => item.id === id) ?? { ...viewOf(doc), orgName: doc.orgId };
}

function viewOf({ _id, createdAt, updatedAt, deletedAt: _deleted, eventAt: _event, statusSetAt: _set, ...rest }: RequestDoc): Omit<RequestView, 'orgName'> {
  return { ...rest, id: _id, createdAt: createdAt.getTime(), updatedAt: updatedAt.getTime() };
}

const GROUP_IDS: [string, ...string[]] = ['other', ...GROUPS.map((group) => group.id)];
const createSchema = z.object({
  title: z.string().trim().min(2, 'Enter the integration').max(200),
  group: z.enum(GROUP_IDS),
  website: z.union([z.literal(''), z.url('Enter a full URL starting with https://').max(500)]).default(''),
  details: z.string().trim().max(5000).default(''),
});

/** A request the super-admin notes down directly (no organization, so no event). */
export async function createRequest(body: unknown, actor: string): Promise<RequestView> {
  const input = parseInput(createSchema, body);
  const recordId = randomUUID();
  const now = new Date();
  const doc: RequestDoc = { _id: `:${recordId}`, orgId: '', recordId, ...input, status: 'requested', requestedBy: actor, response: '', createdAt: now, updatedAt: now };
  await requests().insertOne(doc);
  return { ...viewOf(doc), orgName: 'Super-admin' };
}
