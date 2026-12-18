/**
 * One call of the API as the docs show it, and what is made from its parameters: the address, the body and a curl. The
 * list of calls comes from the server (`GET api/catalogue`), which routes by the same list.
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
  /** The scope a key needs; null: any working key. */
  scope: string | null;
  sampleResponse: string;
  /** Uploads and MCP need more than a form: no Try it. */
  tryable: boolean;
  /** The server can run it as a test, without a key: it changes nothing. */
  safe: boolean;
};

export const KEY_HEADER = 'x-api-key';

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

/** The JSON body of the filled-in body parameters: lists and objects parsed, the version as a number, other text as text. Throws on bad JSON. */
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
    } else if (p.name === 'version' && /^\d+$/.test(raw)) body[p.name] = Number(raw);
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
  if (endpoint.auth === 'session' && endpoint.method !== 'GET') lines.push("  -H 'x-portal-request: 1'");
  let body: Record<string, unknown> | null = null;
  try {
    body = buildBody(endpoint, values);
  } catch {
    body = null;
  }
  if (body) lines.push("  -H 'Content-Type: application/json'", `  -d '${JSON.stringify(body)}'`);
  return lines.join(' \\\n');
}
