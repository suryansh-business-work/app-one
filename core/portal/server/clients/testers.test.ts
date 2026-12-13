import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { checkAnthropic, openAiCompatible } from './ai.ts';
import { testMixpanel, testPosthog } from './analytics.ts';
import { godaddyAuth, testGodaddy, testHostinger } from './domains.ts';
import { cloudinarySignature, signV4, testBunnyStorage, testImagekit } from './storage.ts';

/** Connection tests against stubbed HTTP: no network, no database. */

type Call = { url: string; method: string; headers: Headers; body: unknown };
type Responder = (url: string, call: Call) => Response;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeFetch(respond: Responder) {
  const calls: Call[] = [];
  const impl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const call = { url, method: init?.method ?? 'GET', headers: new Headers(init?.headers), body: init?.body };
    calls.push(call);
    return respond(url, call);
  };
  return { calls, impl };
}

function stubFetch(t: TestContext, respond: Responder): Call[] {
  const { calls, impl } = fakeFetch(respond);
  t.mock.method(globalThis, 'fetch', impl);
  return calls;
}

const failsWith = async (promise: Promise<unknown>, pattern: RegExp) => assert.rejects(promise, (error: Error) => pattern.test(error.message));

test('Bunny Storage lists the zone with its AccessKey and can upload a test file', async (t) => {
  const calls = stubFetch(t, (url, call) => (call.method === 'PUT' ? new Response('', { status: 201 }) : json(200, [{ ObjectName: 'a.png' }, { ObjectName: 'b' }])));
  const config = { storageZone: 'my-zone', accessKey: 'zone-password', hostname: 'sg.storage.bunnycdn.com', cdnUrl: 'https://cdn.example.com/' };
  const outcome = await testBunnyStorage(config, { upload: 'true' });
  assert.equal(outcome.level, 'success');
  assert.equal(calls[0]?.url, 'https://sg.storage.bunnycdn.com/my-zone/');
  assert.equal(calls[0]?.headers.get('accesskey'), 'zone-password');
  assert.equal(calls[1]?.url, 'https://sg.storage.bunnycdn.com/my-zone/dashapp-portal-test/connection-test.txt');
  assert.match(outcome.message, /2 items.*https:\/\/cdn\.example\.com\/dashapp-portal-test\/connection-test\.txt/);
});

test('Bunny Storage reports a wrong password', async (t) => {
  stubFetch(t, () => json(401, { HttpCode: 401, Message: 'Unauthorized' }));
  await failsWith(testBunnyStorage({ storageZone: 'z', accessKey: 'bad' }, {}), /password \(AccessKey\) was rejected/);
});

test('ImageKit lists files with the private key as the Basic user', async (t) => {
  const calls = stubFetch(t, () => json(200, []));
  const outcome = await testImagekit({ privateKey: 'private_abc' }, {});
  assert.equal(outcome.level, 'success');
  assert.equal(calls[0]?.url, 'https://api.imagekit.io/v1/files?limit=1');
  assert.equal(calls[0]?.headers.get('authorization'), `Basic ${Buffer.from('private_abc:').toString('base64')}`);
  stubFetch(t, () => json(403, { message: 'Your account cannot be authenticated.' }));
  await failsWith(testImagekit({ privateKey: 'private_bad' }, {}), /private key was rejected/);
});

test('S3 signatures match the AWS Signature Version 4 example', () => {
  const headers = signV4({
    method: 'GET', url: new URL('https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J'), region: 'us-east-1', accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', date: new Date('2013-05-24T00:00:00Z'),
  });
  assert.match(headers.authorization ?? '', /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/);
  // Cloudinary's documented example (Authentication signatures).
  assert.equal(cloudinarySignature({ timestamp: '1315060510', public_id: 'sample_image', eager: 'w_400,h_300,c_pad|w_260,h_200,c_crop' }, 'abcd'), 'bfd09f95f331f558cbd1320e67aa8d488770583e');
});

test('OpenAI-compatible providers list models and check the chosen one', async (t) => {
  const calls = stubFetch(t, () => json(200, { object: 'list', data: [{ id: 'model-a' }, { id: 'model-b' }] }));
  assert.equal((await openAiCompatible('groq')({ apiKey: 'gsk_x', model: 'model-b' })).level, 'success');
  assert.equal(calls[0]?.url, 'https://api.groq.com/openai/v1/models');
  assert.equal(calls[0]?.headers.get('authorization'), 'Bearer gsk_x');
  assert.equal((await openAiCompatible('openai')({ apiKey: 'sk-x', model: 'missing' })).level, 'warning');
  stubFetch(t, () => json(401, { error: { message: 'Incorrect API key provided' } }));
  await failsWith(openAiCompatible('deepseek')({ apiKey: 'sk-bad' }), /DeepSeek: the API key was rejected \(Incorrect API key provided\)/);
});

test('Anthropic is checked through the official SDK with the documented headers', async () => {
  const model = { type: 'model', id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', created_at: '2026-11-01T00:00:00Z' };
  const ok = fakeFetch((url) => (url.includes('/v1/models/claude-opus-5-5') ? json(200, model)
    : url.includes('/v1/models/') ? json(404, { type: 'error', error: { type: 'not_found_error', message: 'model: nope' } })
    : json(200, { data: [model], has_more: false, first_id: model.id, last_id: model.id })));
  const outcome = await checkAnthropic('sk-ant-test', 'claude-opus-5-5', ok.impl);
  assert.equal(outcome.level, 'success');
  assert.match(outcome.message, /Claude Opus 5\.5 is available/);
  assert.match(ok.calls[0]?.url ?? '', /^https:\/\/api\.anthropic\.com\/v1\/models\?limit=1$/);
  // SDK 1.x sends the API key as a Bearer credential.
  assert.equal(ok.calls[0]?.headers.get('authorization'), 'Bearer sk-ant-test');
  assert.equal(ok.calls[0]?.headers.get('anthropic-version'), '2026-10-21');
  assert.equal((await checkAnthropic('sk-ant-test', 'nope', ok.impl)).level, 'warning');
  const denied = fakeFetch(() => json(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }));
  await failsWith(checkAnthropic('sk-ant-bad', '', denied.impl), /Anthropic: the API key was rejected \(authentication_error\)/);
  const forbidden = fakeFetch(() => json(403, { type: 'error', error: { type: 'permission_error', message: 'no' } }));
  await failsWith(checkAnthropic('sk-ant-x', '', forbidden.impl), /permission_error/);
});

test('Hostinger lists the domain portfolio with a Bearer token', async (t) => {
  const calls = stubFetch(t, () => json(200, [{ id: 1, domain: 'example.com', type: 'domain', status: 'active' }]));
  const outcome = await testHostinger({ apiToken: 'hostinger-token' });
  assert.equal(outcome.level, 'success');
  assert.match(outcome.message, /1 domain in the portfolio \(example\.com\)/);
  assert.equal(calls[0]?.url, 'https://developers.hostinger.com/api/domains/v1/portfolio');
  assert.equal(calls[0]?.headers.get('authorization'), 'Bearer hostinger-token');
  stubFetch(t, () => json(401, { message: 'Unauthenticated.' }));
  await failsWith(testHostinger({ apiToken: 'bad' }), /Hostinger: the API token was rejected/);
});

test('GoDaddy uses a personal access token, or the legacy key and secret', async (t) => {
  assert.equal(godaddyAuth({ token: 'pat' }), 'Bearer pat');
  assert.equal(godaddyAuth({ apiKey: 'key', apiSecret: 'secret' }), 'sso-key key:secret');
  const calls = stubFetch(t, () => json(200, [{ domain: 'a.com' }, { domain: 'b.com' }]));
  assert.equal((await testGodaddy({ token: 'pat', environment: 'api.ote-godaddy.com' })).level, 'success');
  assert.equal(calls[0]?.url, 'https://api.ote-godaddy.com/v1/domains?limit=5');
  stubFetch(t, () => json(403, { code: 'ACCESS_DENIED', message: 'Authenticated user is not allowed access' }));
  assert.equal((await testGodaddy({ token: 'pat' })).level, 'warning');
  await failsWith(testGodaddy({}), /add a personal access token/);
});

test('Mixpanel needs a service account to test, then reads /api/app/me in the right region', async (t) => {
  assert.equal((await testMixpanel({ projectToken: 'a'.repeat(32) })).level, 'warning');
  const calls = stubFetch(t, () => json(200, { status: 'ok', results: { name: 'ci-bot', projects: { 12345: { name: 'App' } } } }));
  const outcome = await testMixpanel({ serviceAccountUsername: 'ci-bot.1.mp-service-account', serviceAccountSecret: 's3cret', region: 'eu', projectId: '12345' });
  assert.equal(outcome.level, 'success');
  assert.equal(calls[0]?.url, 'https://eu.mixpanel.com/api/app/me');
  assert.equal((await testMixpanel({ serviceAccountUsername: 'u', serviceAccountSecret: 's', projectId: '999' })).level, 'warning');
});

test('PostHog checks the project key, then the personal key on the app host', async (t) => {
  const calls = stubFetch(t, (url) => (url.includes('/decide/') ? json(200, { featureFlags: {} })
    : url.includes('/api/users/@me/') ? json(200, { email: 'dev@example.com' })
    : json(200, { name: 'Production' })));
  const outcome = await testPosthog({ projectApiKey: 'phc_abc', host: 'https://eu.i.posthog.com', personalApiKey: 'phx_abc', projectId: '42' });
  assert.equal(outcome.level, 'success');
  assert.equal(calls[0]?.url, 'https://eu.i.posthog.com/decide/?v=3');
  assert.equal(calls[1]?.url, 'https://eu.posthog.com/api/users/@me/');
  assert.equal(calls[2]?.url, 'https://eu.posthog.com/api/projects/42/');
  stubFetch(t, () => json(401, { type: 'authentication_error', detail: 'Project API key invalid.' }));
  await failsWith(testPosthog({ projectApiKey: 'phc_bad' }), /project API key was rejected/);
});
