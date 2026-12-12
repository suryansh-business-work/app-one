/**
 * The reference of the portal HTTP API (every dashapp portal answers it; core/platform/README.md "HTTP API") and of
 * this portal's key routes. Paths, methods, parameter names and samples are what a caller sends and receives.
 */

export type Where = 'path' | 'query' | 'body' | 'header';
export type Auth = 'session' | 'key' | 'mcp' | 'none';

export type ApiParam = { name: string; where: Where; required: boolean; description: string; example?: string };

export type ApiEndpoint = {
  id: string;
  group: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  title: string;
  description: string;
  auth: Auth;
  params: ApiParam[];
  sampleResponse: string;
  /** Uploads and MCP need more than a form: no Try it. */
  tryable: boolean;
};

export const KEY_HEADER = 'x-api-key';

const ORG: ApiParam = { name: 'org', where: 'path', required: true, description: 'The organization slug (in the address bar after /o/).' };
const MODULE: ApiParam = { name: 'module', where: 'path', required: true, description: 'A module id of the portal, such as api-clients or webhooks.', example: 'api-clients' };
const ID: ApiParam = { name: 'id', where: 'path', required: true, description: 'The record id (from a list or a create answer).' };

const RECORD = `{
  "id": "4f1c…",
  "values": { "name": "Billing sync", "environment": "production", "status": "active" },
  "createdAt": "2026-12-12T10:00:00Z", "updatedAt": "2026-12-12T10:00:00Z",
  "createdBy": "asha@acme.com", "updatedBy": "asha@acme.com",
  "version": 1, "deletedAt": null, "source": null, "refs": {}
}`;

export const API_ENDPOINTS: ApiEndpoint[] = [
  {
    id: 'whoami', group: 'API keys', method: 'GET', path: '/api/v1/whoami', auth: 'key', tryable: true,
    title: 'Check a key',
    description: 'Answers the organization and the key\'s name and scopes. Refused (401) for unknown, revoked and expired keys, 403 when the key\'s API client is suspended, 429 over the client\'s requests per minute. Every call is written to the request log.',
    params: [],
    sampleResponse: `{
  "organization": { "slug": "acme", "name": "Acme Corp" },
  "key": { "id": "9b2e…", "name": "CI key", "prefix": "dk_live_3f", "scopes": ["read"], "expiresOn": null, "client": "Billing sync" }
}`,
  },
  {
    id: 'session', group: 'Portal', method: 'GET', path: '/api/session', auth: 'session', tryable: true,
    title: 'Who is signed in',
    description: 'The signed-in person, this portal, the organizations they may open it in and the other apps. 401 with a sign-in link when not signed in.',
    params: [],
    sampleResponse: `{
  "user": { "email": "asha@acme.com", "name": "Asha Rao", "admin": false },
  "portal": { "id": "developers", "name": "Developers" },
  "orgs": [{ "slug": "acme", "name": "Acme Corp", "logo": null, "role": "owner", "portals": ["developers"] }]
}`,
  },
  {
    id: 'health', group: 'Portal', method: 'GET', path: '/health', auth: 'none', tryable: true,
    title: 'Health',
    description: 'Whether the portal, its database and its event connection work.',
    params: [],
    sampleResponse: '{ "status": "ok", "database": "ok", "events": "ok" }',
  },
  {
    id: 'summary', group: 'Portal', method: 'GET', path: '/api/o/{org}/summary', auth: 'session', tryable: true,
    title: 'Overview figures',
    description: 'The KPIs and charts of the overview. Percent values are fractions from 0 to 1.',
    params: [ORG, { name: 'today', where: 'query', required: false, description: 'The viewer\'s date (YYYY-MM-DD), for "$today" filters.' }],
    sampleResponse: `{ "kpis": [{ "id": "active-keys", "label": "Active API keys", "value": 3, "format": "number", "hint": "Keys that can call the API now" }], "charts": [] }`,
  },
  {
    id: 'list', group: 'Records', method: 'GET', path: '/api/o/{org}/m/{module}', auth: 'session', tryable: true,
    title: 'List records',
    description: 'One page of a module\'s records, with search, filters (f.<field>=value) and sorting. pageSize is 10, 25, 50 or 100.',
    params: [
      ORG, MODULE,
      { name: 'q', where: 'query', required: false, description: 'Search text, matched against the searchable fields.' },
      { name: 'page', where: 'query', required: false, description: 'Page number, from 1.' },
      { name: 'pageSize', where: 'query', required: false, description: '10, 25, 50 or 100.' },
      { name: 'sort', where: 'query', required: false, description: 'A field key, createdAt or updatedAt.' },
      { name: 'dir', where: 'query', required: false, description: 'asc or desc.' },
    ],
    sampleResponse: `{ "items": [${RECORD.replace(/\n/g, '\n  ')}], "total": 1, "page": 1, "pageSize": 25 }`,
  },
  {
    id: 'board', group: 'Records', method: 'GET', path: '/api/o/{org}/m/{module}/board', auth: 'session', tryable: true,
    title: 'Board columns',
    description: 'Records grouped by the module\'s board field, at most 50 per column; the last column ("Other") holds the rest.',
    params: [ORG, MODULE, { name: 'q', where: 'query', required: false, description: 'Search text.' }],
    sampleResponse: '{ "columns": [{ "value": "active", "label": "Active", "total": 1, "items": [] }] }',
  },
  {
    id: 'create', group: 'Records', method: 'POST', path: '/api/o/{org}/m/{module}', auth: 'session', tryable: true,
    title: 'Create a record',
    description: 'Checks every value against its field (required, type, pattern, links, unique sets). 422 names the fields that are wrong.',
    params: [ORG, MODULE, { name: 'values', where: 'body', required: true, description: 'The record\'s values by field key (JSON).', example: '{ "name": "Billing sync", "environment": "sandbox", "status": "active" }' }],
    sampleResponse: RECORD,
  },
  {
    id: 'read', group: 'Records', method: 'GET', path: '/api/o/{org}/m/{module}/{id}', auth: 'session', tryable: true,
    title: 'Read a record',
    description: 'One record, with the titles of the records it links to in refs.',
    params: [ORG, MODULE, ID],
    sampleResponse: RECORD,
  },
  {
    id: 'update', group: 'Records', method: 'PUT', path: '/api/o/{org}/m/{module}/{id}', auth: 'session', tryable: true,
    title: 'Update a record',
    description: 'Send every value and the version you read. A stale version answers 409 with the current record.',
    params: [ORG, MODULE, ID, { name: 'values', where: 'body', required: true, description: 'All of the record\'s values (JSON).' }, { name: 'version', where: 'body', required: true, description: 'The version you read.', example: '1' }],
    sampleResponse: RECORD.replace('"version": 1', '"version": 2'),
  },
  {
    id: 'delete', group: 'Records', method: 'DELETE', path: '/api/o/{org}/m/{module}/{id}', auth: 'session', tryable: true,
    title: 'Delete a record',
    description: 'A soft delete: the record can be restored. 204 when done.',
    params: [ORG, MODULE, ID, { name: 'version', where: 'query', required: false, description: 'The version you read; refused when it changed since.' }],
    sampleResponse: '(204 No Content)',
  },
  {
    id: 'restore', group: 'Records', method: 'POST', path: '/api/o/{org}/m/{module}/{id}/restore', auth: 'session', tryable: true,
    title: 'Restore a record',
    description: 'Brings a deleted record back.',
    params: [ORG, MODULE, ID],
    sampleResponse: RECORD.replace('"version": 1', '"version": 3'),
  },
  {
    id: 'upload', group: 'Files', method: 'POST', path: '/api/o/{org}/files', auth: 'session', tryable: false,
    title: 'Upload a file',
    description: 'Multipart, one part named file (at most 25 MB). Then save { "id": … } in a file field. The type is read from the file\'s bytes.',
    params: [ORG, { name: 'module', where: 'query', required: false, description: 'The module of the file field, to check its types and size.' }, { name: 'field', where: 'query', required: false, description: 'The file field.' }],
    sampleResponse: '{ "id": "f81d…", "name": "contract.pdf", "mime": "application/pdf", "size": 48213 }',
  },
  {
    id: 'download', group: 'Files', method: 'GET', path: '/api/o/{org}/files/{id}', auth: 'session', tryable: false,
    title: 'Download a file',
    description: 'The stored file. Images and PDFs open in the browser, other types download.',
    params: [ORG, ID],
    sampleResponse: '(the file)',
  },
  {
    id: 'mcp', group: 'MCP', method: 'POST', path: '/mcp', auth: 'mcp', tryable: false,
    title: 'MCP',
    description: 'The portal\'s records as MCP tools (streamable HTTP) for AI assistants. Send Authorization: Bearer <MCP_TOKEN>.',
    params: [],
    sampleResponse: '{ "jsonrpc": "2.0", "id": 1, "result": { "tools": [] } }',
  },
];

export const GROUPS = [...new Set(API_ENDPOINTS.map((e) => e.group))];

/** The path with {tokens} filled in (empty ones kept as {token}) and the query parameters given. */
export function buildPath(endpoint: ApiEndpoint, values: Record<string, string>): string {
  let path = endpoint.path;
  for (const param of endpoint.params.filter((p) => p.where === 'path')) {
    const value = values[param.name]?.trim();
    path = path.replace(`{${param.name}}`, value ? encodeURIComponent(value) : `{${param.name}}`);
  }
  const query = endpoint.params
    .filter((p) => p.where === 'query' && values[p.name]?.trim())
    .map((p) => `${p.name}=${encodeURIComponent(values[p.name]!.trim())}`)
    .join('&');
  return query ? `${path}?${query}` : path;
}

/** The JSON body of the filled-in body parameters: objects and numbers parsed, other text as text. Throws on bad JSON. */
export function buildBody(endpoint: ApiEndpoint, values: Record<string, string>): Record<string, unknown> | null {
  const params = endpoint.params.filter((p) => p.where === 'body' && values[p.name]?.trim());
  if (params.length === 0) return null;
  const body: Record<string, unknown> = {};
  for (const p of params) {
    const raw = values[p.name]!.trim();
    if (/^[[{]/.test(raw)) {
      try {
        body[p.name] = JSON.parse(raw);
      } catch {
        throw new Error(`${p.name} is not valid JSON.`);
      }
    } else if (/^-?\d+(\.\d+)?$/.test(raw)) body[p.name] = Number(raw);
    else body[p.name] = raw;
  }
  return body;
}

/** A copy-pasteable curl for the endpoint, with the right sign-in for it. */
export function buildCurl(endpoint: ApiEndpoint, values: Record<string, string>, origin: string, apiKey: string): string {
  const lines = [`curl -X ${endpoint.method} '${origin}${buildPath(endpoint, values)}'`];
  if (endpoint.auth === 'key') lines.push(`  -H '${KEY_HEADER}: ${apiKey.trim() || 'YOUR_API_KEY'}'`);
  if (endpoint.auth === 'session') lines.push("  -H 'Cookie: dashapp_sso=YOUR_SESSION'");
  if (endpoint.auth === 'mcp') lines.push("  -H 'Authorization: Bearer YOUR_MCP_TOKEN'");
  if (endpoint.method !== 'GET') lines.push("  -H 'x-portal-request: 1'");
  let body: Record<string, unknown> | null = null;
  try {
    body = buildBody(endpoint, values);
  } catch {
    body = null;
  }
  if (body) lines.push("  -H 'Content-Type: application/json'", `  -d '${JSON.stringify(body)}'`);
  return lines.join(' \\\n');
}
