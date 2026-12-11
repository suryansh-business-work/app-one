// Full journey that writes data: website form → Rust API → MongoDB → MCP. Test stack only.
import { expect, test } from '@playwright/test';

const base = process.env['BASE_URL'] ?? 'http://127.0.0.1:18080';
const token = process.env['MCP_TOKEN'] ?? '';

test.skip(base.includes('dashapp.cloud'), 'writes leads: never run against production');
test.skip(!token, 'MCP_TOKEN is required to check the saved lead');

async function mcp(request: import('@playwright/test').APIRequestContext, body: object, session?: string) {
  return request.post('/mcp', {
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      ...(session ? { 'mcp-session-id': session } : {}),
    },
    data: body,
  });
}

function rpc(text: string): { result?: { content: { text: string }[] } } {
  const line = text.split('\n').find((l) => l.startsWith('data:') && l.includes('"id"'));
  return JSON.parse(line ? line.slice(5) : text);
}

test('a visitor message reaches the operator through MCP', async ({ page, request }, info) => {
  const email = `e2e-${info.project.name}-${Date.now()}@example.com`;
  await page.goto('/#contact');
  await page.getByLabel('Name').fill('E2E Visitor');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Company (optional)').fill('Playwright');
  await page.getByLabel('What do you want to build?').fill('A booking app for our studio, tested end to end.');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('#cf-status')).toHaveText('Thanks! We got your message and will reply by email.');
  await expect(page.getByLabel('Work email')).toHaveValue('');

  const init = await mcp(request, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } } });
  expect(init.status()).toBe(200);
  const session = init.headers()['mcp-session-id'];
  expect((await mcp(request, { jsonrpc: '2.0', method: 'notifications/initialized' }, session)).status()).toBe(202);
  const list = await mcp(request, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_leads', arguments: { limit: 100 } } }, session);
  const leads = JSON.parse(rpc(await list.text()).result?.content[0]?.text ?? '{}').leads as { email: string; company: string; status: string }[];
  const mine = leads.find((l) => l.email === email);
  expect(mine).toMatchObject({ company: 'Playwright', status: 'new' });
});
