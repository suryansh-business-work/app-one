import { mockApi } from '@dashapp/platform-ui/testing';
import { render, screen, waitFor } from '@testing-library/react';
import type { Link } from './api.ts';
import { Connect } from './Connect.tsx';
import { click, link, type } from './test/fixtures.ts';

const ASK = 'GET /api/device-links/ABCD-2345';
const YES = 'POST /api/device-links/ABCD-2345/approve';
const NO = 'POST /api/device-links/ABCD-2345/deny';
function show(answer: unknown, routes: Record<string, unknown> = {}, query = '?code=ABCD-2345') {
  const api = mockApi({ [ASK]: answer, ...routes });
  render(<Connect query={query} />);
  return api;
}
const ONE: Partial<Link> = { orgs: [{ slug: 'acme', name: 'Acme Corp', logo: null, access: true }] };

test('a person checks the computer and the code, and connects it to their organization', async () => {
  const api = show(link(), { [YES]: { status: 500, body: { error: 'Not now' } } });
  expect(await screen.findByRole('heading', { level: 1, name: 'Connect this computer to the Time Tracker?' })).toBeInTheDocument();
  expect(screen.getByText('ASHA-PC')).toBeInTheDocument();
  expect(screen.getByText('Windows')).toBeInTheDocument();
  expect(screen.getByText('ABCD-2345')).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Acme Corp' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Beta Ltd' })).toBeDisabled();
  click('Connect');
  expect(await screen.findByText('Not now')).toBeInTheDocument();
  api.set(YES, {});
  click('Connect');
  expect(await screen.findByText('Your computer is connected')).toBeInTheDocument();
  expect(api.to(YES)[1]!.body).toEqual({ org: 'acme' });
});

test('with two organizations the person chooses, and can say no', async () => {
  const both = link({ orgs: [...link(ONE).orgs, { slug: 'beta', name: 'Beta Ltd', logo: null, access: true }], device: { name: 'Box', platform: 'linux', osName: 'Ubuntu', appVersion: '1.2.0' } });
  const api = show(both, { [NO]: {} });
  expect(await screen.findByRole('button', { name: 'Connect' })).toBeDisabled();
  expect(screen.getByText('Ubuntu')).toBeInTheDocument();
  click('Beta Ltd', 'radio');
  expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled();
  click('Do not connect');
  expect(await screen.findByText('Nothing was connected')).toBeInTheDocument();
  expect(api.to(NO)).toHaveLength(1);
});

test('without access nowhere to connect', async () => {
  show(link({ orgs: [] }));
  expect(await screen.findByText(/^You may not track time in any organization yet/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled();
});

test('the code can be typed in, and a wrong one tried again', async () => {
  show(link(), { 'GET /api/device-links/WRONG': { status: 404, body: { error: 'This code is wrong or too old.' } } }, '');
  click('Next');
  expect(await screen.findByText('Enter the code the app shows')).toBeInTheDocument();
  type('Code', 'wrong');
  click('Next');
  expect(await screen.findByText('This code is wrong or too old.')).toBeInTheDocument();
  click('Enter another code');
  type('Code', 'abcd-2345');
  click('Next');
  expect(await screen.findByText('ASHA-PC')).toBeInTheDocument();
});

test('somebody who is not signed in waits for the sign-in page', async () => {
  const api = show({ status: 401, body: { error: 'Sign in' } });
  await waitFor(() => expect(api.to(ASK)).toHaveLength(1));
  expect(screen.queryByText('This computer cannot be connected')).toBeNull();
  expect(screen.getByRole('progressbar')).toBeInTheDocument();
});
