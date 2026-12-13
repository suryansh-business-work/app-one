import Anthropic from '@anthropic-ai/sdk';
import type { TestOutcome } from './connectors.ts';
import { errorOf, fail, field, getJson, ok, warn, type Config, type Json } from './probe.ts';

/** Connection tests for model providers: list models (free, read-only) and check the chosen model is available. */

type Compatible = { service: string; base: string };

/** Providers with an OpenAI-compatible GET /models. */
export const OPENAI_COMPATIBLE: Record<string, Compatible> = {
  openai: { service: 'OpenAI', base: 'https://api.openai.com/v1' },
  deepseek: { service: 'DeepSeek', base: 'https://api.deepseek.com' },
  mistral: { service: 'Mistral AI', base: 'https://api.mistral.ai/v1' },
  groq: { service: 'Groq', base: 'https://api.groq.com/openai/v1' },
  xai: { service: 'xAI', base: 'https://api.x.ai/v1' },
};

function modelIds(body: Json): string[] {
  const data = body.data;
  return Array.isArray(data) ? data.map((model) => field(model, 'id')).filter(Boolean) : [];
}

/** Tester for an OpenAI-compatible provider. */
export function openAiCompatible(id: keyof typeof OPENAI_COMPATIBLE & string) {
  return async (config: Config): Promise<TestOutcome> => {
    const provider = OPENAI_COMPATIBLE[id];
    if (!provider) throw new Error(`Unknown provider ${id}`);
    const headers: Record<string, string> = { authorization: `Bearer ${config.apiKey ?? ''}` };
    if (config.organization) headers['openai-organization'] = config.organization;
    const { status, body } = await getJson(provider.service, `${provider.base}/models`, { headers });
    if (status === 401) fail(provider.service, `the API key was rejected (${errorOf(body, status)})`);
    if (status === 403) fail(provider.service, `the API key may not list models (${errorOf(body, status)})`);
    if (status >= 400) fail(provider.service, errorOf(body, status));
    const ids = modelIds(body);
    if (config.model && !ids.includes(config.model)) {
      return warn(`API key accepted, but ${config.model} is not in the ${String(ids.length)} models this key can use.`);
    }
    return ok(`API key accepted; ${String(ids.length)} models available${config.model ? `, including ${config.model}` : ''}.`);
  };
}

export async function testGemini(config: Config): Promise<TestOutcome> {
  const headers = { 'x-goog-api-key': config.apiKey ?? '' };
  const root = 'https://generativelanguage.googleapis.com/v1beta';
  const { status, body } = await getJson('Gemini', `${root}/models?pageSize=1`, { headers });
  if (status === 400 || status === 401 || status === 403) fail('Gemini', `the API key was rejected (${errorOf(body, status)})`);
  if (status >= 400) fail('Gemini', errorOf(body, status));
  if (!config.model) return ok('API key accepted.');
  const name = config.model.startsWith('models/') ? config.model : `models/${config.model}`;
  const model = await getJson('Gemini', `${root}/${name}`, { headers });
  if (model.status === 404) return warn(`API key accepted, but the model ${config.model} was not found.`);
  if (model.status >= 400) fail('Gemini', errorOf(model.body, model.status));
  return ok(`API key accepted; ${field(model.body, 'displayName') || config.model} is available.`);
}

export async function testOpenRouter(config: Config): Promise<TestOutcome> {
  const { status, body } = await getJson('OpenRouter', 'https://openrouter.ai/api/v1/key', { headers: { authorization: `Bearer ${config.apiKey ?? ''}` } });
  if (status === 401 || status === 403) fail('OpenRouter', `the API key was rejected (${errorOf(body, status)})`);
  if (status >= 400) fail('OpenRouter', errorOf(body, status));
  const label = field(body, 'data', 'label');
  const accepted = `API key${label ? ` ${label}` : ''} accepted`;
  if (!config.model) return ok(`${accepted}.`);
  const model = await getJson('OpenRouter', `https://openrouter.ai/api/v1/models/${config.model.split('/').map(encodeURIComponent).join('/')}/endpoints`);
  if (model.status === 404) return warn(`${accepted}, but OpenRouter has no model ${config.model}.`);
  if (model.status >= 400) fail('OpenRouter', errorOf(model.body, model.status));
  return ok(`${accepted}; ${config.model} is available.`);
}

/**
 * Claude API check through the official SDK: list one model, then look up the chosen one. `fetchImpl` lets tests
 * answer without the network.
 */
export async function checkAnthropic(apiKey: string, model: string, fetchImpl?: typeof fetch): Promise<TestOutcome> {
  const client = new Anthropic({ apiKey, timeout: 15_000, maxRetries: 1, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  try {
    let first = '';
    for await (const info of client.models.list({ limit: 1 })) {
      first = info.display_name || info.id;
      break;
    }
    if (!model) return ok(`API key accepted${first ? `; newest model: ${first}` : ''}.`);
    try {
      const info = await client.models.retrieve(model);
      return ok(`API key accepted; ${info.display_name || info.id} is available.`);
    } catch (error) {
      if (error instanceof Anthropic.NotFoundError) return warn(`API key accepted, but the model ${model} was not found.`);
      throw error;
    }
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) fail('Anthropic', 'the API key was rejected (authentication_error)');
    if (error instanceof Anthropic.PermissionDeniedError) fail('Anthropic', 'the API key may not use the Models API (permission_error)');
    if (error instanceof Anthropic.APIConnectionError) fail('Anthropic', 'the Claude API could not be reached. Check the network and try again.');
    if (error instanceof Anthropic.APIError) fail('Anthropic', error.message || `HTTP ${String(error.status)}`);
    throw error;
  }
}

export const testAnthropic = (config: Config): Promise<TestOutcome> => checkAnthropic(config.apiKey ?? '', config.model ?? '');
