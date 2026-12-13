import { HttpError } from '../validate.ts';
import type { TestOutcome } from './connectors.ts';
import { fetchService, text } from './http.ts';

/** Shared helpers for connection tests: read-only calls with a timeout and readable messages. */

export type Config = Record<string, string>;
export type Json = Record<string, unknown>;

export const ok = (message: string): TestOutcome => ({ level: 'success', message });
export const warn = (message: string): TestOutcome => ({ level: 'warning', message });

/** Ends the test with an error naming the service. */
export function fail(service: string, message: string): never {
  throw new HttpError(502, `${service}: ${message}`);
}

/** fetch with a timeout, parsing the body as JSON when it is JSON (an empty object otherwise). */
export async function getJson(service: string, url: string, init?: RequestInit): Promise<{ status: number; body: Json; list: unknown[] }> {
  const response = await fetchService(service, url, init);
  const raw = await response.text();
  let parsed: unknown = {};
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    parsed = {};
  }
  const list = Array.isArray(parsed) ? parsed : [];
  const body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Json) : {};
  return { status: response.status, body, list };
}

export function basic(user: string, password: string): string {
  return `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
}

/** A field of nested API JSON as text: field(body, 'error', 'message'). */
export function field(value: unknown, ...path: string[]): string {
  let current: unknown = value;
  for (const key of path) current = current && typeof current === 'object' ? (current as Json)[key] : undefined;
  return text(current);
}

/** The first readable error message in common API error shapes. */
export function errorOf(body: Json, status: number): string {
  return field(body, 'error', 'message') || field(body, 'message') || field(body, 'error') || field(body, 'detail') || field(body, 'errors', '0', 'message') || `HTTP ${String(status)}`;
}

/** Strips trailing slashes so paths can be appended. */
export function base(url: string): string {
  return url.replace(/\/+$/, '');
}

/** Body of the optional upload test: a tiny text file under dashapp-portal-test/. */
export const TEST_FILE = { folder: 'dashapp-portal-test', name: 'connection-test.txt', body: 'Uploaded by the dashapp portal to check the storage settings. Safe to delete.\n' };
