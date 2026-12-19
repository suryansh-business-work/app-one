import { mockApi } from '@dashapp/platform-ui/testing';
import { render, screen, waitFor } from '@testing-library/react';
import { linkToken, PublicUpload } from './PublicUpload.tsx';
import { click, drawing, type, upload } from './test/fixtures.ts';

const PAGE = 'GET /api/t/tok';
const page = (extra = {}, org = {}) => ({
  kind: 'upload', org: { name: 'acme Corp', logo: null, ...org },
  page: { title: 'Event photos', message: 'JPG please', askName: true, status: 'active', maxFiles: 5, left: 2, maxMb: 25, kinds: ['image'], formats: ['jpg', 'png'], shrink: { compressImages: true, shrinkTo: 100, imageQuality: 80, convertTo: 'same' }, expiresAt: '2026-12-31T10:00:00Z', ...extra },
});
const sendable = { 'POST /api/u/start': { id: 'u1', partSize: 99, parts: 1, key: 'k' }, 'PUT /api/u/u1/parts/0': { status: 204 }, 'POST /api/u/u1/finish': { name: 'a.jpg', size: 1 } };
const setup = (routes = {}) => {
  const api = mockApi({ [PAGE]: page(), ...sendable, ...routes });
  render(<PublicUpload token="tok" />);
  return api;
};
const pics = (...names: string[]) => names.map((n) => new File(['x'], n, { type: 'image/jpeg' }));

test('finds the token of a link', () => {
  expect(linkToken('/s/abc_-1/')).toBe('abc_-1');
  expect(linkToken('/o/acme')).toBeNull();
});

test('asks who sends, then takes as many files as are left', async () => {
  const api = setup();
  expect(await screen.findByRole('heading', { name: 'Event photos' })).toBeInTheDocument();
  expect(screen.getByText('JPG please')).toBeInTheDocument();
  expect(screen.getByText('A')).toBeInTheDocument();
  expect(screen.getByText('Enter your name and email first.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Choose files' })).toBeDisabled();
  type(/^Your name/, 'Ben');
  type(/^Your email/, 'ben@example.com');
  expect(screen.getByText('Images up to 25 MB each (JPG, PNG). 2 of 5 files left.')).toBeInTheDocument();
  upload('Files', pics('a.jpg', 'b.jpg', 'c.jpg'));
  expect(await screen.findByText('Thank you! Your 2 files were sent. You may close this page.')).toBeInTheDocument();
  expect(screen.getByText('Not every file was added: this link takes 5 in all.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Choose files' })).toBeDisabled();
  expect(api.to('POST /api/u/start').map((c) => c.body)).toEqual(['a.jpg', 'b.jpg'].map((name) => ({ token: 'tok', name, size: 1, senderName: 'Ben', senderEmail: 'ben@example.com' })));
});

test('a refused file can be tried again', async () => {
  const api = setup({ [PAGE]: page({ askName: false, message: null }, { logo: '/logo.png' }), 'POST /api/u/start': { status: 400, body: { error: 'Documents are not taken here.' } } });
  await screen.findByRole('heading', { name: 'Event photos' });
  upload('Files', pics('a.jpg'));
  expect(await screen.findByText('Documents are not taken here.')).toBeInTheDocument();
  expect(screen.queryByText(/Thank you/)).toBeNull();
  api.set('POST /api/u/start', sendable['POST /api/u/start']);
  click('Try again');
  expect(await screen.findByText('Thank you! Your file was sent. You may close this page.')).toBeInTheDocument();
});

test('pictures are made smaller first, and one that can go on keeps its place', async () => {
  drawing({ bytes: 3 });
  const api = setup({ [PAGE]: page({ askName: false, left: 1 }), 'POST /api/u/u1/finish': { status: 502, body: { error: 'Away.' } } });
  await screen.findByRole('heading', { name: 'Event photos' });
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 });
  upload('Files', [new File(['x'.repeat(50)], 'a.jpg', { type: 'image/jpeg' })]);
  expect(await screen.findByText('Away. “Try again” goes on where it stopped.', {}, { timeout: 10_000 })).toBeInTheDocument();
  vi.useRealTimers();
  expect(api.to('POST /api/u/start')[0]!.body).toMatchObject({ size: 3 });
  expect(screen.getByRole('button', { name: 'Choose files' })).toBeDisabled();
  api.set('GET /api/u/u1', { id: 'u1', partSize: 99, parts: 1, missing: [] });
  api.set('POST /api/u/u1/finish', { name: 'a.jpg', size: 3 });
  click('Try again');
  expect(await screen.findByText(/^Thank you! Your file was sent/)).toBeInTheDocument();
  expect(api.to('POST /api/u/start')).toHaveLength(1);
}, 30_000);

test('a closed link says why, and an unknown one too', async () => {
  const api = setup({ [PAGE]: page({ status: 'expired' }) });
  expect(await screen.findByText('This link has expired. Ask for a new one.')).toBeInTheDocument();
  expect(screen.queryByTestId('drop-zone')).toBeNull();
  api.set(PAGE, { status: 404, body: { error: 'This link does not exist.' } });
  render(<PublicUpload token="tok" />);
  await waitFor(() => expect(screen.getByText('This link does not exist.')).toBeInTheDocument());
});
