import type { TestOutcome } from './connectors.ts';
import { base, basic, errorOf, fail, field, getJson, ok, warn, type Config } from './probe.ts';

/** Connection tests for code hosts: who the token belongs to, and that it can see the namespace or workspace. */

export async function testGitlab(config: Config): Promise<TestOutcome> {
  const root = `${base(config.baseUrl || 'https://gitlab.com')}/api/v4`;
  const headers = { 'private-token': config.token ?? '' };
  const user = await getJson('GitLab', `${root}/user`, { headers });
  if (user.status === 401) fail('GitLab', 'the access token was rejected or has expired');
  if (user.status === 403) fail('GitLab', 'the access token needs the api or read_user scope');
  if (user.status >= 400) fail('GitLab', errorOf(user.body, user.status));
  const who = field(user.body, 'username') || 'the token';
  if (!config.namespace) return ok(`Signed in as ${who}.`);
  const namespace = await getJson('GitLab', `${root}/namespaces/${encodeURIComponent(config.namespace)}`, { headers });
  if (namespace.status === 404) return warn(`Signed in as ${who}, but the group or user ${config.namespace} was not found or is not visible to the token.`);
  if (namespace.status >= 400) fail('GitLab', errorOf(namespace.body, namespace.status));
  return ok(`Signed in as ${who}; ${field(namespace.body, 'full_path') || config.namespace} is reachable.`);
}

export async function testBitbucket(config: Config): Promise<TestOutcome> {
  const headers = { authorization: basic(config.email ?? '', config.apiToken ?? ''), accept: 'application/json' };
  const user = await getJson('Bitbucket', 'https://api.bitbucket.org/2.0/user', { headers });
  if (user.status === 401) fail('Bitbucket', 'the email and API token were rejected');
  if (user.status === 403) fail('Bitbucket', 'the API token needs the read:user:bitbucket scope');
  if (user.status >= 400) fail('Bitbucket', errorOf(user.body, user.status));
  const who = field(user.body, 'display_name') || config.email || 'the account';
  if (!config.workspace) return ok(`Signed in as ${who}.`);
  const workspace = await getJson('Bitbucket', `https://api.bitbucket.org/2.0/workspaces/${encodeURIComponent(config.workspace)}`, { headers });
  if (workspace.status === 404 || workspace.status === 403) return warn(`Signed in as ${who}, but the workspace ${config.workspace} is not visible to the token.`);
  if (workspace.status >= 400) fail('Bitbucket', errorOf(workspace.body, workspace.status));
  return ok(`Signed in as ${who}; workspace ${field(workspace.body, 'name') || config.workspace} is reachable.`);
}
