import { mockApi, record } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ReviewsPage } from './ReviewsPage.tsx';
import { choose, click, dialog, M, open, page, pick, product, SHOP, type } from './test/fixtures.tsx';

const LIST = `GET ${M('reviews')}`;
const one = (values: Record<string, unknown> = {}, refs = { product: { id: 'p1', title: 'Cotton shirt' as string | null, deleted: false } }) =>
  record({ reviewer: 'Asha', product: 'p1', rating: '4', comment: 'Lovely', status: 'pending', verified: true, ...values }, { id: 'rev1', refs });
const show = (path = '/o/acme/reviews', role: 'admin' | 'member' = 'admin') => open(<ReviewsPage title="Reviews" />, path, role);
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

test('shows, hides and searches reviews', async () => {
  const api = mockApi({ [LIST]: page([one()]), [`POST ${SHOP}/reviews/rev1`]: {} });
  show();
  expect(await screen.findByText('Lovely')).toBeInTheDocument();
  expect(screen.getByText('Bought it')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Cotton shirt' })).toHaveAttribute('href', '/o/acme/products/p1');
  expect(api.to(LIST)[0]!.query.get('f.status')).toBe('pending');
  api.set(LIST, page([]));
  click('Show');
  expect(await screen.findByText('Nothing to check.')).toBeInTheDocument();
  expect(api.to(`POST ${SHOP}/reviews/rev1`)[0]!.body).toEqual({ status: 'published' });

  api.set(LIST, page([one({ status: 'published', verified: false, comment: null })]));
  fireEvent.click(screen.getByRole('tab', { name: 'All' }));
  expect(await screen.findByText('No words, only stars.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Show' })).not.toBeInTheDocument();
  api.set(`POST ${SHOP}/reviews/rev1`, { status: 500, body: { error: 'Try later.' } });
  click('Hide');
  await waitFor(() => expect(api.to(`POST ${SHOP}/reviews/rev1`)[1]!.body).toEqual({ status: 'hidden' }));
  type('Search reviews', 'zzz');
  api.set(LIST, page([]));
  expect(await screen.findByText('No reviews here.')).toBeInTheDocument();
  expect(api.to(LIST).at(-1)!.query.get('q')).toBe('zzz');
});

test('answers a review, and changes the answer', async () => {
  const api = mockApi({ [LIST]: page([one({ status: 'hidden' }, { product: { id: 'p1', title: null, deleted: true } })]), [`POST ${SHOP}/reviews/rev1`]: {} });
  show('/o/acme/reviews?selectedtab=hidden', 'member');
  expect(await screen.findByRole('link', { name: 'The product' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Hide' })).not.toBeInTheDocument();
  click('Answer');
  const box = await dialog();
  type('Answer', 'Thank you', box);
  api.set(LIST, page([one({ status: 'hidden', reply: 'Thank you' })]));
  click('Save the answer', box);
  await gone();
  expect(await screen.findByText('Thank you')).toBeInTheDocument();
  expect(api.to(`POST ${SHOP}/reviews/rev1`)[0]!.body).toEqual({ reply: 'Thank you' });
  click('Change the answer');
  expect(within(await dialog()).getByLabelText('Answer')).toHaveValue('Thank you');
  click('Cancel');
  await gone();
});

test('an admin deletes a review after saying yes', async () => {
  const api = mockApi({ [LIST]: page([record({ reviewer: 'Asha', rating: '1', status: 'pending' }, { id: 'rev1' })]), [`DELETE ${SHOP}/reviews/rev1`]: { status: 500, body: { error: 'Try later.' } } });
  show();
  const remove = async (answer: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    click(answer, await dialog());
    await gone();
  };
  await remove('Cancel');
  await remove('Delete');
  expect(await screen.findByText('Try later.')).toBeInTheDocument();
  api.set(`DELETE ${SHOP}/reviews/rev1`, new Response(null, { status: 204 }));
  api.set(LIST, page([]));
  await remove('Delete');
  expect(await screen.findByText('Nothing to check.')).toBeInTheDocument();
});

test('turns pages', async () => {
  const api = mockApi({ [LIST]: page([one()], 30) });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Go to next page' }));
  await waitFor(() => expect(api.to(LIST).at(-1)!.query.get('page')).toBe('2'));
});

test('adds a review that came another way', async () => {
  const api = mockApi({ [LIST]: page([]), [`GET ${M('products')}`]: page([product().record]), [`POST ${SHOP}/reviews`]: { status: 422, body: { error: 'Look again.', fields: { email: 'This person reviewed it.' } } } });
  show();
  click('Add a review');
  const box = await dialog();
  await pick(/Product/, 'shirt', 'Cotton shirt', box);
  click('Add the review', box);
  expect(await within(box).findByText('Enter a name.')).toBeInTheDocument();
  type(/name/, 'Ravi', box);
  type('Email', 'ravi@acme.com', box);
  click('Add the review', box);
  expect(await within(box).findByText('This person reviewed it.')).toBeInTheDocument();
  type('What they say', 'Good', box);
  await choose('Rating', '3 of 5', box);
  fireEvent.click(within(box).getByLabelText('Show it at once'));
  api.set(`POST ${SHOP}/reviews`, {});
  click('Add the review', box);
  await gone();
  expect(api.to(`POST ${SHOP}/reviews`)[1]!.body).toEqual({ product: 'p1', reviewer: 'Ravi', email: 'ravi@acme.com', rating: 3, comment: 'Good', show: true });
});
