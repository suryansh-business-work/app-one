/** Checks the HR forms share. */
import { rules, y } from '@dashapp/platform-ui';

export const NOTE_MAX = 500;

/** Text that may stay empty: nothing then. */
export const optional = (max = 1000) => y.string().trim().transform((v: string) => v || undefined).max(max, `Must be at most ${max} characters`);

/** A text that says why: `why` is what an empty or too short one gets to read. */
export const reasonRule = (why: string) => rules.text(NOTE_MAX).required(why).min(3, why);

/** Without `why` the note may stay empty. */
export const noteSchema = (why?: string) => y.object({ note: why ? reasonRule(why) : optional(NOTE_MAX) });
