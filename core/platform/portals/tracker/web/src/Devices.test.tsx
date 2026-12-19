import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Devices } from './Devices.tsx';
import { boss, click, confirm, device, exported, MIN, open } from './test/fixtures.ts';

const LIST = [
  device(), device({ id: 'd2', name: 'Laptop', person: null, email: 'ida@acme.com', osName: '', platform: 'linux', osVersion: '', online: false, appVersion: '1.1.0', clockOffsetMs: -5 * MIN, waiting: 3, memoryMb: null, screens: null, resolution: '' }),
];
const show = (routes: Record<string, unknown>) => open(<Devices title="Devices" />, boss(), routes);

test('computers with their state and version, and signing one out', async () => {
  const { api } = show({ 'GET devices': { devices: LIST, newest: '1.2.0' }, 'DELETE devices/d2': { status: 500, body: { error: 'Not now' } } });
  expect(await screen.findByText('1.1.0, not the newest')).toBeInTheDocument();
  expect(screen.getByText('The newest is 1.2.0')).toBeInTheDocument();
  expect(screen.getByText('of 2 computers')).toBeInTheDocument();
  expect(await exported()).toMatch(/ida@acme\.com,Laptop,Offline,linux,1\.1\.0/);
  fireEvent.click(screen.getByText('ASHA-PC'));
  expect(await screen.findByText('16 GB')).toBeInTheDocument();
  expect(screen.getByText('2 · 1920x1080')).toBeInTheDocument();
  expect(screen.getByText('Right')).toBeInTheDocument();
  expect(screen.getByText('Nothing')).toBeInTheDocument();
  click('Close');
  await waitFor(() => expect(screen.queryByText('16 GB')).toBeNull());
  fireEvent.click(screen.getByText('Laptop'));
  expect(await screen.findByText('Wrong by 5 minutes; corrected')).toBeInTheDocument();
  expect(screen.getByText('3 items')).toBeInTheDocument();
  click('Sign out');
  await confirm('Cancel');
  click('Sign out');
  await confirm('Sign out');
  expect(await screen.findByText('Not now')).toBeInTheDocument();
  api.set('DELETE /api/o/acme/devices/d2', {});
  api.set('GET /api/o/acme/devices', { devices: [LIST[0]], newest: '1.2.0' });
  click('Sign out');
  await confirm('Sign out');
  expect(await screen.findByText('The computer was signed out.')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText('Laptop')).toBeNull());
});

test('no computer, and no version to compare with', async () => {
  const view = show({ 'GET devices': { devices: [], newest: null } });
  expect(await screen.findByText(/^No computer is connected yet/)).toBeInTheDocument();
  view.unmount();
  show({ 'GET devices': { devices: [LIST[1]], newest: null } });
  expect(await screen.findByText('1.1.0')).toBeInTheDocument();
  expect(screen.queryByText(/^The newest is/)).toBeNull();
});
