/** What the planner's pages work out themselves: what a network still needs, the next time of a weekday, hashtags. */
import type { BulkAnswer, NetworkRule, Planner, Target } from './api.ts';

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** What stands between this post and its network; the server checks the same before it goes out. */
export function stillNeeds(rule: NetworkRule, text: string, media: string, link: string): string[] {
  const out: string[] = [];
  const length = [...text].length;
  if (length > rule.max) out.push(`${length - rule.max} characters too many`);
  if (!text && (rule.text || (!media && !link))) out.push('a text');
  if (rule.media && !media) out.push(rule.media === 'video' ? 'a video' : 'an image or a video');
  return out;
}

/** The next moment a weekday (1 is Monday) and time come round on a clock `offset` minutes ahead of UTC. */
export function nextAt(weekday: number, time: string, offset: number, now = new Date()): string {
  const local = new Date(now.getTime() + offset * 60_000);
  const [h = 0, m = 0] = time.split(':').map(Number);
  const days = (weekday - 1 - ((local.getUTCDay() + 6) % 7) + 7) % 7;
  const at = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days, h, m) - offset * 60_000;
  return new Date(at > now.getTime() ? at : at + 7 * 86_400_000).toISOString();
}

/** Puts hashtags under a text, leaving out the ones it has already. */
export function withTags(text: string, tags: string[]): string {
  const there = new Set(text.toLowerCase().split(/\s+/));
  const fresh = tags.map((t) => `#${t}`).filter((t) => !there.has(t.toLowerCase()));
  return [text.trimEnd(), fresh.join(' ')].filter(Boolean).join('\n\n');
}

/** Every place a post can go: each account, and the network itself where no account is added yet. */
export function places(planner: Planner): Array<Target & { key: string; label: string }> {
  return planner.rules.flatMap((r) => {
    const mine = planner.accounts.filter((a) => a.network === r.id);
    if (mine.length === 0) return [{ key: r.id, network: r.id, account: '', label: r.name }];
    return mine.map((a) => ({ key: `${r.id}:${a.id}`, network: r.id, account: a.id, label: `${r.name}: ${a.name ?? 'unnamed account'}` }));
  });
}

/** "3 posts changed", and why the others did not. */
export function bulkText(r: BulkAnswer, done: string): string {
  const said = `${r.done} ${r.done === 1 ? 'post' : 'posts'} ${done}.`;
  if (r.failed === 0) return said;
  const why = [...new Set(r.results.flatMap((x) => (x.message ? [x.message] : [])))].slice(0, 3).join(' ');
  return `${said} ${r.failed} could not: ${why}`;
}

/** One entry a line, or separated by commas. */
export const entries = (s: string): string[] => s.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
