import { loadIntegration } from '../integrations.ts';
import { HttpError } from '../validate.ts';
import { fetchService } from './http.ts';

/** Checks the Expo access token against the Expo GraphQL API. */
export async function testExpo(): Promise<string> {
  const config = await loadIntegration('expo');
  const response = await fetchService('Expo', 'https://api.expo.dev/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.token ?? ''}` },
    body: JSON.stringify({ query: '{ meActor { __typename id } }' }),
  });
  const data = (await response.json().catch(() => null)) as { data?: { meActor?: { __typename?: string } | null }; errors?: Array<{ message?: string }> } | null;
  if (!response.ok || !data?.data?.meActor) throw new HttpError(502, `Expo rejected the token: ${data?.errors?.[0]?.message ?? `HTTP ${response.status}`}`);
  return `Connected to Expo as a ${data.data.meActor.__typename ?? 'user'}${config.owner ? ` for ${config.owner}` : ''}.`;
}
