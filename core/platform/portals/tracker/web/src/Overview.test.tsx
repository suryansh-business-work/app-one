import { screen, waitFor, within } from '@testing-library/react';
import { custom } from './custom.tsx';
import portal from '../../portal.json';
import { Overview } from './Overview.tsx';
import { boss, claim, click, consentText, device, H, livePerson, nobody, open, report, setup, showTables, total, tracked } from './test/fixtures.ts';

const TEAM = {
  'GET team/live': { at: 0, people: [livePerson(), livePerson({ email: 'ida@acme.com', state: 'paused' })] }, 'GET team/claims': { claims: [claim()] },
  'GET devices': { devices: [device(), device({ id: 'd2', online: false, osName: '', platform: 'linux' })], newest: null },
  'GET reports/hours': report({ people: [...report().people, { email: 'ida@acme.com', name: 'Ida Moe', days: [], total: total({ workedMs: 9 * H }) }, { email: 'kim@acme.com', name: 'Kim Lee', days: [], total: total({ workedMs: 0 }) }] }),
};

test('every custom section has a page', () => {
  const pages = Object.keys(custom);
  expect(portal.sections.filter((s) => s.kind === 'custom' && !pages.includes(s.id))).toEqual([]);
  expect(pages.filter((id) => !portal.sections.some((s) => s.id === id))).toEqual([]);
});

test('a person sees their day, and what is missing before the first session', async () => {
  const view = open(<Overview title="Overview" />, tracked({ consent: { ...consentText(), acceptedAt: null, nameRequired: false } }));
  expect(await screen.findByText('3 h of 8 h')).toBeInTheDocument();
  expect(screen.getByText(/^Nothing is recorded yet/)).toBeInTheDocument();
  view.unmount();
  open(<Overview title="Overview" />, tracked({ today: { ...tracked().today, targetMs: 0, dayOff: { kind: 'holiday', name: 'Founders day' } } }));
  expect(await screen.findByText(/Working · Founders day$/)).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
});

test('somebody without access and without a team', async () => {
  open(<Overview title="Overview" />, nobody());
  expect(await screen.findByText(/^Nothing is recorded about you/)).toBeInTheDocument();
});

test('a manager sees the team now and this month', async () => {
  open(<Overview title="Overview" />, boss(), TEAM);
  expect(await screen.findByText('Most hours this month')).toBeInTheDocument();
  expect(screen.getByText('Computers by system')).toBeInTheDocument();
  showTables();
  expect(screen.getByRole('row', { name: 'Ida Moe 9 h' })).toBeInTheDocument();
  expect(await screen.findByText('8 h expected until now')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Decide on claims' })).toHaveAttribute('href', '/o/acme/approvals');
});

test('tiles wait for their figures', async () => {
  open(<Overview title="Overview" />, nobody({ leads: true }), { 'GET team/live': TEAM['GET team/live'], 'GET reports/hours': { status: 500, body: { error: 'Not now' } } });
  expect(await screen.findByText('Not now')).toBeInTheDocument();
  expect((await screen.findAllByText('—')).length).toBe(3);
});

test('the month shows before the computers do', async () => {
  open(<Overview title="Overview" />, nobody({ leads: true }), { ...TEAM, 'GET devices': () => new Promise(() => {}) });
  expect(await screen.findByText('Computers by system')).toBeInTheDocument();
});

test('an owner is led through the first steps of their organization', async () => {
  const { api, sent } = open(<Overview title="Overview" />, boss(), { ...TEAM, 'GET setup': setup(), 'POST setup': { status: 500, body: { error: 'Not now' } } });
  expect(await screen.findByText('Set up the Time Tracker for Acme Corp')).toBeInTheDocument();
  expect(screen.getByText('3 steps left.')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Open settings' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Choose people' })).toHaveAttribute('href', '/o/acme/people');
  expect(screen.getByText(/^Install the app and sign in/)).toBeInTheDocument();
  click('Hide');
  expect(await screen.findByText('Not now')).toBeInTheDocument();
  api.set('POST /api/o/acme/setup', {});
  click('Read it');
  expect(within(await screen.findByRole('dialog')).getByText('We bill by the hour.')).toBeInTheDocument();
  click('Cancel');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  click('Read it');
  click('This is right');
  await waitFor(() => expect(sent('POST setup').at(-1)!.body).toEqual({ consent: 'v1' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  api.set('GET /api/o/acme/setup', setup({ hidden: true }));
  click('Hide');
  await waitFor(() => expect(screen.queryByText(/^Set up the Time Tracker/)).toBeNull());
});

test('no app to download yet', async () => {
  open(<Overview title="Overview" />, boss(), { ...TEAM, 'GET setup': setup({ releases: 0 }) });
  expect(await screen.findByText('The app will be ready to download soon.')).toBeInTheDocument();
});
