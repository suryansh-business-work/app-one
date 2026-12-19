/** The forms of the assistant's pages, checked the way the server checks them. */
import { rules, y } from '@dashapp/platform-ui';
import type { Article } from './assistantApi.ts';
import { fromLocal } from './assistantParts.tsx';

/** A text of `from` to `to` characters, spaces around it not counted. */
const text = (from: number, to: number) => {
  const why = `Use ${from} to ${to} characters.`;
  return y.string().trim().required(why).min(from, why).max(to, why);
};
const whole = (from: number, to: number) => rules.whole(from, to, `Use a whole number from ${from} to ${to}.`);
/** A limit of one's own; empty is none. */
const own = (to: number) => whole(1, to).notRequired().default(null);
const names = y.array(y.string().defined()).defined();
const moment = y.string().nullable().defined().transform(fromLocal);

export const commentSchema = y.object({ comment: rules.text(500) });
export const handoverSchema = y.object({ need: text(10, 2000), withChat: y.boolean().defined() });
export const answerSchema = y.object({ answer: text(2, 4000) });
export const whereSchema = y.object({ question: text(2, 500) });
export const factSchema = y.object({ text: text(3, 200) });
export const titleSchema = y.object({ title: text(1, 80) });
export const stopSchema = y.object({ why: text(3, 300) });
export const modelsSchema = y.object({ answer: y.string().trim().defined(), check: y.string().trim().defined() });
export const previewSchema = y.object({ role: y.string().defined(), portals: names, question: y.string().defined() });

export const articleSchema = y.object({
  title: text(3, 200),
  topic: rules.text(80),
  tags: names.transform((_, typed: string) => typed.split(',').map((tag) => tag.trim()).filter(Boolean)).max(20, 'Use at most 20 tags.'),
  status: y.string<Article['status']>().defined(),
  audience: names,
  body: text(10, 20000),
  version: y.number().defined(),
});

export const noteSchema = y.object({
  title: text(3, 120),
  body: text(10, 4000),
  enabled: y.boolean().defined(),
  priority: whole(0, 100),
  audience: names,
  startsAt: moment,
  endsAt: moment.test('order', 'The end must be after the start.', (end, { parent }) => !end || !parent.startsAt || parent.startsAt < end),
});

export const personSchema = y.object({
  access: y.string().defined(),
  perMinute: own(120),
  perDay: own(10000),
  instructions: rules.text(2000),
  note: rules.text(300),
  allow: names,
  block: names,
  endsAt: moment,
});
