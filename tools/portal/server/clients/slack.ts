import { loadIntegration, maybeLoadIntegration } from '../integrations.ts';
import { HttpError } from '../validate.ts';
import { fetchService } from './http.ts';

type SlackResponse = { ok: boolean; error?: string; [key: string]: unknown };

async function slack(method: string, token: string, body: Record<string, unknown>): Promise<SlackResponse> {
  const response = await fetchService('Slack', `https://slack.com/api/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({ ok: false, error: `HTTP ${response.status}` }))) as SlackResponse;
  if (!data.ok) throw new HttpError(502, `Slack: ${data.error ?? 'request failed'}`);
  return data;
}

export async function testSlack(): Promise<string> {
  const config = await loadIntegration('slack');
  const auth = await slack('auth.test', config.botToken ?? '', {});
  return `Connected to the ${String(auth.team)} workspace as ${String(auth.user)}.`;
}

export type SlackChannel = { id: string; name: string; isPrivate: boolean; isMember: boolean };

/** Channels the bot can see, for the channel picker. Needs the channels:read (and groups:read for private) scope. */
export async function listSlackChannels(): Promise<SlackChannel[]> {
  const config = await maybeLoadIntegration('slack');
  if (!config?.botToken) return [];
  const data = await slack('conversations.list', config.botToken, { types: 'public_channel,private_channel', exclude_archived: true, limit: 500 });
  const channels = (data.channels ?? []) as Array<{ id: string; name: string; is_private?: boolean; is_member?: boolean }>;
  return channels
    .map((channel) => ({ id: channel.id, name: channel.name, isPrivate: channel.is_private === true, isMember: channel.is_member === true }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Posts a message to the project channel, or the default channel. Never throws: notifications must not block releases. */
export async function notifySlack(channelId: string | undefined, text: string): Promise<boolean> {
  try {
    const config = await maybeLoadIntegration('slack');
    const channel = channelId || config?.defaultChannelId;
    if (!config?.botToken || !channel) return false;
    await slack('chat.postMessage', config.botToken, { channel, text, unfurl_links: false });
    return true;
  } catch {
    return false;
  }
}
