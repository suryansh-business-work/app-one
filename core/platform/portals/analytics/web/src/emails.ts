import { y } from '@dashapp/platform-ui';

/** Email addresses written with commas, spaces or on lines of their own, once each. */
export function emailList(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
}

/** The same in a form: typed as one text, sent as a list. */
export const emails = () => y.array(y.string().defined()).defined().transform((_, typed: string) => emailList(typed));
