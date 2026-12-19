import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Approvals } from './Approvals.tsx';
import { boss, claim, click, confirm, ME, open, REASONS, type } from './test/fixtures.ts';

const C1 = 'POST team/claims/c1/decision';
const QUEUE = { claims: [claim(), claim({ id: 'c2', name: null, person: 'ida@acme.com' }), claim({ id: 'c3', person: ME, name: 'Asha Rao' }), claim({ id: 'c4', status: 'approved', note: 'A call', decisionNote: 'Fine' })], reasons: REASONS };
const show = (routes: Record<string, unknown> = {}) => open(<Approvals title="Approvals" />, boss(), { 'GET team/claims': QUEUE, ...routes });

test('a manager approves or declines, with a reason for a no', async () => {
  const { sent } = show({ [C1]: {} });
  expect(await screen.findByText('Somebody else decides on your own claims.')).toBeInTheDocument();
  click('Approve the claim of Ben Roy');
  expect(await screen.findByText(/^Ben Roy, .*45 min: Visit at Globex/)).toBeInTheDocument();
  click('Approve');
  await waitFor(() => expect(sent(C1)[0]?.body).toEqual({ approve: true, note: '' }));
  expect(await screen.findByText('Approved. The time counts now.')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  click('Decline the claim of Ben Roy');
  click('Decline');
  expect(await screen.findByText('Say why')).toBeInTheDocument();
  type(/^Why not/, 'Which client?');
  click('Decline');
  await waitFor(() => expect(sent(C1)[1]?.body).toEqual({ approve: false, note: 'Which client?' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  click('Decline the claim of ida@acme.com');
  click('Cancel');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('several claims at once, never one’s own', async () => {
  const { sent } = show({ [C1]: {}, 'POST team/claims/c2/decision': {} });
  await screen.findByText('Somebody else decides on your own claims.');
  fireEvent.click(screen.getAllByRole('checkbox')[0]!);
  click('Approve');
  await confirm('Approve');
  expect(await screen.findByText('2 claims approved.')).toBeInTheDocument();
  expect(sent('POST team/claims/c3/decision')).toHaveLength(0);
});

test('decided claims keep their answer', async () => {
  const view = show();
  fireEvent.click(await screen.findByRole('tab', { name: 'Decided' }));
  expect(await screen.findByText('Fine')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
  view.unmount();
  show({ 'GET team/claims': { claims: [], reasons: REASONS } });
  expect(await screen.findByText('Nothing waits for you.')).toBeInTheDocument();
  click('Decided', 'tab');
  expect(await screen.findByText('No claims were decided yet.')).toBeInTheDocument();
});
