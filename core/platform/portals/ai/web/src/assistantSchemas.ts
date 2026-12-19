/** The forms of the assistant's pages, checked the way the server checks them. */
import { z } from '@dashapp/platform-ui';

/** A text of `from` to `to` characters, spaces around it not counted. */
const text = (from: number, to: number) => {
  const why = `Use ${from} to ${to} characters.`;
  return z.string().trim().min(from, why).max(to, why);
};
/** A box holding a whole number; with `blank`, nothing is "not set". */
const whole = (from: number, to: number, blank = false) =>
  z.string().trim().refine((s) => (blank && !s) || (/^\d+$/.test(s) && Number(s) >= from && Number(s) <= to), `Use a whole number from ${from} to ${to}.`);

export const commentSchema = z.object({ comment: z.string().trim().max(500, 'Use 500 characters at most.') });
export const handoverSchema = z.object({ need: text(10, 2000), withChat: z.boolean() });
export const answerSchema = z.object({ answer: text(2, 4000) });
export const factSchema = z.object({ text: text(3, 200) });
export const titleSchema = z.object({ title: text(1, 80) });
export const stopSchema = z.object({ why: text(3, 300) });

export const articleSchema = z.object({
  title: text(3, 200),
  topic: z.string().trim().max(80, 'Use 80 characters at most.'),
  tags: z.string().refine((s) => s.split(',').filter((t) => t.trim()).length <= 20, 'Use at most 20 tags.'),
  status: z.string(),
  audience: z.array(z.string()),
  body: text(10, 20000),
});
export type ArticleForm = z.input<typeof articleSchema>;

export const noteSchema = z.object({
  title: text(3, 120),
  body: text(10, 4000),
  enabled: z.boolean(),
  priority: whole(0, 100),
  audience: z.array(z.string()),
  startsAt: z.string(),
  endsAt: z.string(),
}).refine((n) => !n.startsAt || !n.endsAt || n.startsAt < n.endsAt, { path: ['endsAt'], message: 'The end must be after the start.' });
export type NoteForm = z.input<typeof noteSchema>;

export const personSchema = z.object({
  access: z.string(),
  perMinute: whole(1, 120, true),
  perDay: whole(1, 10000, true),
  instructions: z.string().trim().max(2000, 'Use 2000 characters at most.'),
  note: z.string().trim().max(300, 'Use 300 characters at most.'),
  allow: z.array(z.string()),
  block: z.array(z.string()),
  endsAt: z.string(),
});
export type PersonForm = z.input<typeof personSchema>;
