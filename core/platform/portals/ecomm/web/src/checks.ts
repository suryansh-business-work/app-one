/** Checks of typed text that several forms of the shop share. Text passes when it is empty, unless `required()` follows. */
import { ApiError, rules } from '@dashapp/platform-ui';
import { isAmount, isCount } from './api.ts';

/** Text that fits once something is typed. */
export const fits = (ok: (text: string) => boolean, message: string) => rules.text().test('fits', message, (value) => !value || ok(value));
export const AMOUNT = 'Enter an amount such as 120 or 99.50.';
export const amount = () => fits(isAmount, AMOUNT);
export const COUNT = 'Enter a whole number.';
export const count = (message = COUNT) => fits(isCount, message);

/** Where a message of the server belongs in this form. */
type Fit = (key: string, message: string) => [string, string];
/** Waits for the server; what it finds wrong comes under the names this form has for it. */
export async function fitted<T>(work: Promise<T>, fit: Fit): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    throw new ApiError(error.status, error.message, Object.fromEntries(Object.entries(error.fields).map(([key, message]) => fit(key, message))));
  }
}
/** The server names a line by its place among those that were sent; `at`: the place each of them has in the form. */
export const linesAt = (name: string, at: readonly number[]): Fit => (key, message) => {
  const line = /^\w+\.(\d+)/.exec(key);
  return [line ? `${name}.${at[Number(line[1])]}` : key, message];
};
