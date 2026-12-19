import { ApiError } from '@dashapp/platform-ui';
import { fitted, linesAt } from './checks.ts';

const at = linesAt('pieces', [2]);

test('what the server finds wrong comes at the line of the form', async () => {
  const refused = new ApiError(422, 'Look again.', { 'lines.0.quantity': 'Too many.', why: 'Say why.' });
  await expect(fitted(Promise.reject(refused), at)).rejects.toMatchObject({ status: 422, message: 'Look again.', fields: { 'pieces.2': 'Too many.', why: 'Say why.' } });
});

test('any other error stays as it is', async () => {
  const broken = new TypeError('Broken.');
  await expect(fitted(Promise.reject(broken), at)).rejects.toBe(broken);
});
