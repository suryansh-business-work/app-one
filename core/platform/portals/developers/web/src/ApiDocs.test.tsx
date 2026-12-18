import type { PortalDefinition } from '@dashapp/platform-ui';
import { jsonResponse, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import portal from '../../portal.json';
import { ApiDocs, TryIt } from './ApiDocs.tsx';
import { API_ENDPOINTS, buildBody, buildCurl, buildPath } from './apiReference.ts';

const definition = portal as PortalDefinition;
const endpoint = (id: string) => API_ENDPOINTS.find((e) => e.id === id)!;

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
    expect(() => buildBody(endpoint('create'), { values: '{ name: A }' })).toThrow('values is not valid JSON.');
  });

  it('writes the curl with the right sign-in for each call', () => {
    expect(buildCurl(endpoint('whoami'), {}, 'https://developers.dashapp.cloud', '')).toBe(
      "curl -X GET 'https://developers.dashapp.cloud/api/v1/whoami' \\\n  -H 'x-api-key: YOUR_API_KEY'",
    );
    const create = buildCurl(endpoint('create'), { org: 'acme', module: 'webhooks', values: '{"name":"Hook"}' }, 'https://x', 'k');
    expect(create).toContain("-H 'Cookie: dashapp_sso=YOUR_SESSION'");
    expect(create).toContain("-H 'x-portal-request: 1'");
    expect(create).toContain(`-d '{"values":{"name":"Hook"}}'`);
  });
});

describe('API docs', () => {
  it('lists every group and endpoint and fills the key into the examples', async () => {
    renderPage(<ApiDocs title="API docs" />, { definition });
    for (const g of ['API keys', 'Portal', 'Records', 'Files', 'MCP']) expect(screen.getByRole('heading', { name: g })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('API key'), 'dk_live_abc');
    await userEvent.click(call('GET', '/api/v1/whoami'));
    expect(screen.getByLabelText('Example').textContent).toContain("x-api-key: dk_live_abc");
  });

  it('tries a key call with the key in its header and shows the answer', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ organization: { slug: 'acme' } }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage(<ApiDocs title="API docs" />, { definition });
    await userEvent.click(call('GET', '/api/v1/whoami'));
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    expect(screen.getByText('Enter an API key above to try this call.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('API key'), 'dk_live_abc');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Status 200')).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/whoami');
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('dk_live_abc');
    expect(screen.getByLabelText('Response').textContent).toContain('"slug": "acme"');
  });

  it('sends writes with the portal header, refuses bad JSON and shows errors', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ error: 'Check the highlighted fields.' }, 422));
    vi.stubGlobal('fetch', fetchMock);
    renderPage(<ApiDocs title="API docs" />, { definition });
    await userEvent.click(call('POST', '/api/o/{org}/m/{module}'));
    const panel = screen.getByRole('region');
    expect(within(panel).getByLabelText(/org \(path\)/)).toHaveValue('acme');
    const body = within(panel).getByLabelText(/values \(body\)/);
    await userEvent.clear(body);
    await userEvent.type(body, '{{name: broken');
    await userEvent.click(within(panel).getByRole('button', { name: 'Send request' }));
    expect(within(panel).getByText('values is not valid JSON.')).toBeInTheDocument();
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
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { answer = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage(<ApiDocs title="API docs" />, { definition });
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
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Network down'); }));
    renderPage(<ApiDocs title="API docs" />, { definition });
    await userEvent.click(call('GET', '/health'));
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Network down')).toBeInTheDocument();
  });
});
