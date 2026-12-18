// Tokens and estimated cost, per model, of the Claude Code work behind a pull request.
// The numbers are measured: Claude Code writes every API call with its model and token counts to a transcript
// (~/.claude/projects/<repo>/<session>.jsonl). Only the dollars are derived, from the rate card in ai-pricing.json.
// One message is written as several rows with the same id, and resumed sessions copy earlier history into a new file, so
// rows are merged per message id over all files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PRICING_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ai-pricing.json');
const TOKENS_PER_RATE = 1_000_000;

export function loadPricing(file = PRICING_FILE) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** The rate-card entry for a model id; the longest `match` prefix wins (opus-5-5 beats opus-5). */
export function findRates(model, pricing) {
  let best = null;
  for (const entry of pricing.models) {
    if (model.startsWith(entry.match) && (!best || entry.match.length > best.match.length)) best = entry;
  }
  return best;
}

const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** A transcript `usage` object as the five token counts that are billed at different rates. */
export function normalizeUsage(usage) {
  const split = usage.cache_creation ?? {};
  const written5m = num(split.ephemeral_5m_input_tokens);
  const written1h = num(split.ephemeral_1h_input_tokens);
  return {
    input: num(usage.input_tokens),
    output: num(usage.output_tokens),
    cacheRead: num(usage.cache_read_input_tokens),
    // No TTL split in the row: bill every cache write as the cheaper 5-minute kind.
    cacheWrite5m: written5m + written1h > 0 ? written5m : num(usage.cache_creation_input_tokens),
    cacheWrite1h: written1h,
    fast: usage.speed === 'fast',
  };
}

const TOKEN_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite5m', 'cacheWrite1h'];

/** Streaming rows of one message only ever grow, so the per-field maximum is the final usage. */
function mergeTokens(a, b) {
  const merged = { fast: a.fast || b.fast };
  for (const field of TOKEN_FIELDS) merged[field] = Math.max(a[field], b[field]);
  return merged;
}

/**
 * Estimated USD for one message, or null when the model has no rate card
 * (the caller reports it as unpriced instead of guessing a price).
 */
export function costUsd(tokens, model, pricing) {
  const rates = findRates(model, pricing);
  if (!rates) return null;
  const promptTokens = tokens.input + tokens.cacheRead + tokens.cacheWrite5m + tokens.cacheWrite1h;
  let scale = tokens.fast ? pricing.fastMultiplier : 1;
  if (rates.longPrompt && promptTokens > rates.longPrompt.aboveTokens) scale *= rates.longPrompt.multiplier;
  const cacheRead = rates.cacheRead ?? rates.input * pricing.cacheReadMultiplier;
  const usd =
    tokens.input * rates.input +
    tokens.output * rates.output +
    tokens.cacheRead * cacheRead +
    tokens.cacheWrite5m * rates.input * pricing.cacheWriteMultiplier['5m'] +
    tokens.cacheWrite1h * rates.input * pricing.cacheWriteMultiplier['1h'];
  return (usd / TOKENS_PER_RATE) * scale;
}

/**
 * Folds one transcript's text into `into` (message id → record). Rows of a
 * message merge: earliest timestamp, per-field maximum tokens.
 */
export function collectMessages(text, into = new Map()) {
  for (const line of text.split('\n')) {
    if (!line.includes('"usage"')) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // the last line of a transcript a live session is still writing
    }
    const message = entry.message;
    if (entry.type !== 'assistant' || !message?.usage || !message.model || message.model.startsWith('<')) continue;
    const ts = Date.parse(entry.timestamp);
    if (Number.isNaN(ts)) continue;
    const id = message.id ?? entry.requestId ?? entry.uuid;
    const tokens = normalizeUsage(message.usage);
    const seen = into.get(id);
    if (seen) {
      seen.ts = Math.min(seen.ts, ts);
      seen.tokens = mergeTokens(seen.tokens, tokens);
    } else {
      into.set(id, { id, ts, model: message.model, tokens });
    }
  }
  return into;
}

function emptyTotals() {
  return { messages: 0, output: 0, costUsd: 0, models: new Map(), unpriced: new Set() };
}

/** Input is everything sent to the model: fresh tokens plus what was written to and read from the cache. */
const sentTokens = (tokens) => tokens.input + tokens.cacheRead + tokens.cacheWrite5m + tokens.cacheWrite1h;

function addMessage(totals, record, pricing) {
  const { tokens } = record;
  const usd = costUsd(tokens, record.model, pricing);
  totals.messages += 1;
  totals.output += tokens.output;
  if (usd === null) totals.unpriced.add(record.model);
  else totals.costUsd += usd;
  const model = totals.models.get(record.model) ?? { input: 0, output: 0, usd: 0, unpriced: false };
  model.input += sentTokens(tokens);
  model.output += tokens.output;
  if (usd === null) model.unpriced = true;
  else model.usd += usd;
  totals.models.set(record.model, model);
}

/**
 * Gives every message to the commit whose window holds it. A window is
 * (startMs, endMs]: everything after the previous commit up to and including
 * this one. Returns sha → totals for every window, empty ones included.
 */
export function attribute(records, windows, pricing) {
  const bySha = new Map(windows.map((win) => [win.sha, emptyTotals()]));
  for (const record of records) {
    const win = windows.find((w) => record.ts > w.startMs && record.ts <= w.endMs);
    if (win) addMessage(bySha.get(win.sha), record, pricing);
  }
  return bySha;
}

/**
 * Commit windows from `[{ sha, committedMs }]` in history order. A rebased or
 * cherry-picked commit can carry an earlier date than its parent; the window
 * start never moves backwards, so windows never overlap.
 */
export function buildWindows(commits, parentCommittedMs) {
  let cursor = parentCommittedMs + 999; // the parent's own window ended here
  return commits.map(({ sha, committedMs }) => {
    const endMs = Math.max(cursor, committedMs + 999);
    const win = { sha, startMs: cursor, endMs };
    cursor = endMs;
    return win;
  });
}

/**
 * Adds per-model usage (`model id → { input, output, usd, unpriced }`, a Map or
 * a plain object) into the plain object `into`, which it returns.
 */
export function addModels(into, models) {
  const entries = models instanceof Map ? [...models] : Object.entries(models ?? {});
  for (const [model, usage] of entries) {
    const sum = into[model] ?? { input: 0, output: 0, usd: 0, unpriced: false };
    sum.input += num(usage.input);
    sum.output += num(usage.output);
    sum.usd += num(usage.usd);
    sum.unpriced ||= usage.unpriced === true;
    into[model] = sum;
  }
  return into;
}

/** The models of a usage table under the names people know, costliest first. */
export function modelNames(models, pricing) {
  const usd = new Map();
  for (const [model, usage] of Object.entries(models)) {
    const label = findRates(model, pricing)?.label ?? model;
    usd.set(label, (usd.get(label) ?? 0) + num(usage.usd));
  }
  return [...usd].sort((a, b) => b[1] - a[1]).map(([label]) => label);
}
