/**
 * The super-admin's side of the portal events (core/platform/README.md "Events"). Changes to organizations and
 * members are written to `platformOutbox` and published to RabbitMQ with publisher confirms, so nothing is lost while
 * RabbitMQ is down. When a portal starts it asks for a snapshot, and the super-admin republishes everything.
 *
 *   PORTAL_AMQP_URL  amqp://superadmin:…@rabbitmq:5672/%2f — without it events are off (local use)
 */
import { randomUUID } from 'node:crypto';
import amqp from 'amqplib';
import { getDb } from '../db.ts';
import { applyRequestEvent, parseRequestEvent, REQUEST_EVENTS } from './requests.ts';

export const EXCHANGE = 'dashapp.events';
export const DLX = 'dashapp.dlx';
const QUEUE = 'superadmin';
const SNAPSHOT = 'platform.snapshot.requested';

type OutboxDoc = { _id: string; routingKey: string; body: string; createdAt: Date };
export type Envelope = { id: string; type: string; source: 'superadmin'; orgId: string; occurredAt: string; actor: string; hops: number; data: unknown };

const outbox = () => getDb().collection<OutboxDoc>('platformOutbox');
let wake: (() => void) | null = null;
let snapshotProvider: (() => Promise<void>) | null = null;
let state: 'off' | 'ok' | 'down' = 'off';

export const eventsStatus = () => state;

export function envelope(type: string, orgId: string, actor: string, data: unknown): Envelope {
  return { id: randomUUID(), type, source: 'superadmin', orgId, occurredAt: new Date().toISOString(), actor, hops: 0, data };
}

/** Queues an event. Without PORTAL_AMQP_URL nothing is queued (there is no one to tell). */
export async function queueEvent(type: string, orgId: string, actor: string, data: unknown): Promise<void> {
  if (!process.env.PORTAL_AMQP_URL) return;
  const e = envelope(type, orgId, actor, data);
  await outbox().insertOne({ _id: e.id, routingKey: e.type, body: JSON.stringify(e), createdAt: new Date() });
  wake?.();
}

/** Called when a portal asks for a snapshot: queue every organization and member again. */
export function onSnapshotRequest(provider: () => Promise<void>): void {
  snapshotProvider = provider;
}

async function drain(channel: amqp.ConfirmChannel): Promise<void> {
  for (;;) {
    const batch = await outbox().find().sort({ createdAt: 1, _id: 1 }).limit(100).toArray();
    if (batch.length === 0) return;
    for (const doc of batch) {
      channel.publish(EXCHANGE, doc.routingKey, Buffer.from(doc.body), { persistent: true, contentType: 'application/json', messageId: doc._id });
      await channel.waitForConfirms();
      await outbox().deleteOne({ _id: doc._id });
    }
  }
}

async function session(url: string): Promise<void> {
  const connection = await amqp.connect(url);
  try {
    const closed = new Promise<void>((resolve) => connection.on('close', () => resolve()));
    connection.on('error', () => undefined);
    const channel = await connection.createConfirmChannel();
    await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
    await channel.assertExchange(DLX, 'direct', { durable: true });
    await channel.assertQueue(`${QUEUE}.dead`, { durable: true });
    await channel.bindQueue(`${QUEUE}.dead`, DLX, QUEUE);
    await channel.assertQueue(QUEUE, { durable: true, arguments: { 'x-dead-letter-exchange': DLX, 'x-dead-letter-routing-key': QUEUE } });
    await channel.bindQueue(QUEUE, EXCHANGE, SNAPSHOT);
    // Integration requests from the organizations' Integrations portals (requests.ts).
    for (const key of REQUEST_EVENTS) await channel.bindQueue(QUEUE, EXCHANGE, key);
    await channel.prefetch(5);
    let busy = Promise.resolve();
    const run = (task: () => Promise<void>) => {
      busy = busy.then(task).catch((error) => console.error('platform events:', error instanceof Error ? error.message : error));
      return busy;
    };
    await channel.consume(QUEUE, (message) => {
      if (!message) return;
      const routingKey = message.fields.routingKey;
      if (routingKey === SNAPSHOT) {
        void run(async () => {
          await snapshotProvider?.();
          await drain(channel);
        }).then(() => channel.ack(message));
        return;
      }
      let event: ReturnType<typeof parseRequestEvent>;
      try {
        event = parseRequestEvent(routingKey, JSON.parse(message.content.toString('utf8')));
      } catch (error) {
        // Not a valid request event: park it in superadmin.dead instead of retrying forever.
        console.error(`platform events: rejected ${routingKey}:`, error instanceof Error ? error.message : error);
        channel.nack(message, false, false);
        return;
      }
      void run(() => applyRequestEvent(event).then(
        () => channel.ack(message),
        (error: unknown) => {
          console.error('platform events: could not store an integration request; retrying:', error instanceof Error ? error.message : error);
          setTimeout(() => {
            try {
              channel.nack(message, false, true);
            } catch {
              // The channel closed meanwhile; RabbitMQ redelivers unacknowledged messages.
            }
          }, 5_000);
        },
      ));
    });
    wake = () => void run(() => drain(channel));
    const tick = setInterval(() => wake?.(), 5_000);
    state = 'ok';
    console.log('Platform events connected');
    await run(() => drain(channel));
    await closed;
    clearInterval(tick);
  } finally {
    wake = null;
    await connection.close().catch(() => undefined);
  }
}

/** Keeps a RabbitMQ connection open (reconnecting with backoff) while the process runs. */
export function startEvents(): void {
  const url = process.env.PORTAL_AMQP_URL;
  if (!url) return;
  state = 'down';
  let delay = 1_000;
  const loop = async () => {
    for (;;) {
      try {
        await session(url);
        delay = 1_000;
      } catch (error) {
        console.error('Platform events unavailable; retrying:', error instanceof Error ? error.message : error);
      }
      state = 'down';
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, 30_000);
    }
  };
  void loop();
}
