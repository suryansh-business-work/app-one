import { jsonResponse, mockApi, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiDocs, TryIt } from './ApiDocs.tsx';
import { buildBody, buildCurl, buildPath } from './apiReference.ts';
import { catalogue, definition, endpoint, ORG } from './fixtures.ts';

const CATALOGUE = `${ORG}/api/catalogue`;

/** Opens the docs; every other request goes to `answer`, which is returned as a mock. */
async function docs(answer: (url: string, init: RequestInit) => Promise<Response>) {
  const sent = vi.fn(answer);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => (url === CATALOGUE ? jsonResponse(catalogue) : sent(url, init))));
  const view = renderPage(<ApiDocs title="API docs" />, { definition, session: sessionAs('developers', 'owner') });
  await screen.findByRole('tab', { name: 'Calls' });
  return { sent, view };
}

/** The bar that opens one call: it starts with the method and the address. */
const call = (method: string, path: string) => screen.getAllByRole('button').find((b) => b.textContent!.startsWith(`${method}${path}`))!;

describe('the API reference', () => {
  it('fills path tokens and query parameters', () => {
    expect(buildPath(endpoint('list'), { org: 'acme', module: 'api-clients', q: 'billing sync', page: ' 2 ' })).toBe('/api/o/acme/m/api-clients?q=billing%20sync&page=2');
    expect(buildPath(endpoint('read'), { org: 'acme', module: '', id: 'r1' })).toBe('/api/o/acme/m/{module}/r1');
  });

  it('builds the body from JSON and numbers and refuses bad JSON', () => {
    expect(buildBody(endpoint('update'), { values: '{ "name": "A" }', version: '3' })).toEqual({ values: { name: 'A' }, version: 3 });
    expect(buildBody(endpoint('list'), {})).toBeNull();
    expect(buildBody(endpoint('update'), { version: 'v3' })).toEqual({ version: 'v3' });
    expect(buildBody(endpoint('send-event'), { type: 'order.paid', reference: '1042' })).toEqual({ type: 'order.paid', reference: '1042' });
    expect(() => buildBody(endpoint('create'), { values: '{ name: A }' })).toThrow('values is not valid JSON.');
  });

  it('writes the curl with the right sign-in for each call', () => {
    expect(buildCurl(endpoint('whoami'), {}, 'https://developers.dashapp.cloud', '')).toBe(
      "curl -X GET 'https://developers.dashapp.cloud/api/v1/whoami' \\\n  -H 'x-api-key: YOUR_API_KEY'",
    );
    expect(buildCurl(endpoint('mcp'), {}, 'https://x', '')).toContain('Authorization: Bearer YOUR_MCP_TOKEN');
    expect(buildCurl(endpoint('create'), { values: '{ broken' }, 'https://x', '')).not.toContain("-d '");
    const create = buildCurl(endpoint('create'), { org: 'acme', module: 'webhooks', values: '{"name":"Hook"}' }, 'https://x', 'k');
    expect(create).toContain("-H 'Cookie: dashapp_sso=YOUR_SESSION'");
    expect(create).toContain("-H 'x-portal-request: 1'");
    expect(create).toContain(`-d '{"values":{"name":"Hook"}}'`);
  });
});

describe('API docs', () => {
  it('lists every group and endpoint with its scope and fills the key into the examples', async () => {
    await docs(async () => jsonResponse({}));
    for (const g of ['Start', 'Events', 'Portal', 'Records', 'MCP']) expect(screen.getByRole('heading', { name: g })).toBeInTheDocument();
    expect(screen.getByText('Scope: write')).toBeInTheDocument();
    expect(screen.getByText('https://developers.example.com/api/v1')).toBeInTheDocument();
    expect(screen.getByText('Send events in from another app.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('API key'), 'dk_live_abc');
    await userEvent.click(call('GET', '/api/v1/whoami'));
    expect(screen.getByLabelText('Example').textContent).toContain("x-api-key: dk_live_abc");
    expect(screen.getByLabelText('Example').textContent).toContain('https://developers.example.com/api/v1/whoami');
  });

  it('finds a call by its method, address or name', async () => {
    await docs(async () => jsonResponse({}));
    await userEvent.type(screen.getByLabelText('Find a call'), 'incoming');
    expect(screen.getByRole('heading', { name: 'Events' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Records' })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Find a call'), ' nothing like it');
    expect(screen.getByText('No call fits your search.')).toBeInTheDocument();
  });

  it('shows the events, the fields and the errors', async () => {
    await docs(async () => jsonResponse({}));
    await userEvent.click(screen.getByRole('tab', { name: 'Events' }));
    expect(within(screen.getByRole('table', { name: 'Events of Deals' })).getByText('crm.deals.*')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Portal' }));
    await userEvent.click(await screen.findByRole('option', { name: 'HR' }));
    expect(screen.getByText('Person created')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Modules and fields' }));
    expect(within(screen.getByRole('table', { name: 'Fields of Deals' })).getByText('new, won')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Errors and limits' }));
    expect(within(screen.getByRole('table', { name: 'Errors' })).getByText('rate_limited')).toBeInTheDocument();
  });

  it('says when the portals have not told their events, and when the list does not load', async () => {
    const api = mockApi({ [`GET ${CATALOGUE}`]: { status: 500, body: { error: 'Database down' } } });
    renderPage(<ApiDocs title="API docs" />, { definition });
    expect(await screen.findByText('Database down')).toBeInTheDocument();
    api.set(`GET ${CATALOGUE}`, { ...catalogue, events: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await userEvent.click(await screen.findByRole('tab', { name: 'Events' }));
    expect(screen.getByText(/The portals have not told what they are made of yet/)).toBeInTheDocument();
  });

  it('lets the server run a call that changes nothing, without a key', async () => {
    const { sent } = await docs(async () => jsonResponse({ id: 'modules', title: 'x', method: 'GET', path: '/x', ok: true, status: 200, ms: 12, error: null, correlationId: 'abc', response: '{"portal":"crm"}' }));
    await userEvent.click(call('GET', '/api/v1/portals/{portal}/modules'));
    await userEvent.click(screen.getByRole('button', { name: 'Test without a key' }));
    expect(await screen.findByText('12 ms, correlation id abc')).toBeInTheDocument();
    expect(screen.getByLabelText('Response').textContent).toContain('"portal": "crm"');
    expect(sent.mock.calls[0]![0]).toBe(`${ORG}/api/test`);
    expect(JSON.parse(sent.mock.calls[0]![1].body as string)).toEqual({ id: 'modules', params: { portal: 'crm' } });
    sent.mockResolvedValueOnce(jsonResponse({ ok: false, status: 404, ms: 3, error: 'There is no portal like that.', correlationId: 'def' }));
    await userEvent.click(screen.getByRole('button', { name: 'Test without a key' }));
    expect(await screen.findByText('3 ms, correlation id def. There is no portal like that.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Response')).not.toBeInTheDocument();
  });

  it('offers no server test to members, nor for calls that change something', async () => {
    mockApi({ [`GET ${CATALOGUE}`]: catalogue });
    renderPage(<ApiDocs title="API docs" />, { definition, session: sessionAs('developers', 'member') });
    await screen.findByRole('tab', { name: 'Calls' });
    await userEvent.click(call('GET', '/api/v1/whoami'));
    await userEvent.click(call('POST', '/api/v1/incoming-events'));
    expect(screen.queryByRole('button', { name: 'Test without a key' })).not.toBeInTheDocument();
  });

  it('tries a key call with the key in its header and shows the answer', async () => {
    const { sent: fetchMock } = await docs(async () => jsonResponse({ organization: { slug: 'acme' } }));
    await userEvent.click(call('GET', '/api/v1/whoami'));
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    expect(screen.getByText('Enter an API key above to send this call.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('API key'), 'dk_live_abc');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Status 200')).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/whoami');
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('dk_live_abc');
    expect(screen.getByLabelText('Response').textContent).toContain('"slug": "acme"');
  });

  it('sends writes with the portal header, refuses bad JSON and shows errors', async () => {
    const { sent: fetchMock } = await docs(async () => jsonResponse({ error: 'Check the highlighted fields.' }, 422));
    await userEvent.click(call('POST', '/api/o/{org}/m/{module}'));
    const panel = screen.getByRole('region');
    expect(within(panel).getByLabelText(/org \(path\)/)).toHaveValue('acme');
    const body = within(panel).getByLabelText(/values \(body\)/);
    await userEvent.clear(body);
    await userEvent.type(body, '{{name: broken');
    await userEvent.click(within(panel).getByRole('button', { name: 'Send request' }));
    expect(await within(panel).findByText('values is not valid JSON.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.clear(body);
    await userEvent.type(body, '{{"name":"Hook"}');
    await userEvent.click(within(panel).getByRole('button', { name: 'Send request' }));
    expect(await within(panel).findByText('Status 422')).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/o/acme/m/api-clients');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['x-portal-request']).toBe('1');
    expect(init.body).toBe('{"values":{"name":"Hook"}}');
  });

  it('shows "Sending…" while waiting, and only the status for an empty answer', async () => {
    let answer: (r: Response) => void = () => {};
    const { sent: fetchMock } = await docs(() => new Promise<Response>((resolve) => { answer = resolve; }));
    await userEvent.click(call('DELETE', '/api/o/{org}/m/{module}/{id}'));
    const panel = screen.getByRole('region');
    expect(within(panel).getByText('This changes real data in this organization.')).toBeInTheDocument();
    for (const [name, value] of [['module', 'webhooks'], ['id', 'r1']] as const) {
      const field = within(panel).getByLabelText(new RegExp(`^${name} \\(path\\)`));
      await userEvent.clear(field);
      await userEvent.type(field, value);
    }
    await userEvent.click(within(panel).getByRole('button', { name: 'Send request' }));
    expect(within(panel).getByRole('button', { name: 'Sending…' })).toBeDisabled();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBeUndefined();
    expect((init.headers as Record<string, string>)['content-type']).toBeUndefined();
    answer(new Response(null, { status: 204 }));
    expect(await within(panel).findByText('Status 204')).toBeInTheDocument();
    expect(within(panel).queryByLabelText('Response')).not.toBeInTheDocument();
  });

  it('blocks Try it until every required parameter is filled', async () => {
    const onValues = vi.fn();
    renderPage(<TryIt endpoint={endpoint('read')} apiKey="" values={{}} onValues={onValues} />, { definition });
    expect(screen.getByLabelText(/id \(path\)/)).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/id \(path\)/), 'r');
    expect(onValues).toHaveBeenCalledWith({ id: 'r' });
  });

  it('says when the request could not be sent', async () => {
    await docs(async () => { throw new Error('Network down'); });
    await userEvent.click(call('GET', '/health'));
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Network down')).toBeInTheDocument();
  });
});
