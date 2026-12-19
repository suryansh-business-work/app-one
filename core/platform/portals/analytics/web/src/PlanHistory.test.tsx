import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PlanVersion, TrackingSettings } from './api.ts';
import { API, savedFiles, show, toast } from './fixtures.ts';
import { PlanFile, PlanHistory } from './PlanHistory.tsx';

const settings = { collecting: true } as TrackingSettings;
const version = (n: number, over: Partial<PlanVersion> = {}): PlanVersion => ({ version: n, at: '2026-12-01T10:00:00Z', by: 'olga@acme.com', action: 'settings', reason: '', changes: ['Days kept: not set to 90'], settings, rules: [], ...over });
const VERSIONS = `${API}/settings/versions`;
const IMPORT = `${API}/settings/import`;
const file = new File([JSON.stringify({ kind: 'tracking-settings' })], 'other.json', { type: 'application/json' });

describe('PlanHistory', () => {
  it('lists every change and puts one back with a reason', async () => {
    const api = mockApi({
      [`GET ${VERSIONS}`]: { current: 3, versions: [version(3, { action: 'restored 1', reason: 'It was better' }), version(2), version(1, { action: 'started', by: '', changes: [] })] },
      [`POST ${VERSIONS}/1/restore`]: { version: 4 },
    });
    show(<PlanHistory />);
    expect(await screen.findByText('3. Version 1 put back')).toBeInTheDocument();
    expect(screen.getByText('2. Settings changed')).toBeInTheDocument();
    expect(screen.getByText('1. Where it started')).toBeInTheDocument();
    expect(screen.getByText('Holds now')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Put version 1 back' }));
    await userEvent.click(screen.getByRole('button', { name: 'Put back' }));
    expect(await screen.findByText('Say why')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Why' }), 'Wrong change');
    await userEvent.click(screen.getByRole('button', { name: 'Put back' }));
    await toast('Version 1 holds again.');
    expect(api.to(`POST ${VERSIONS}/1/restore`)[0]!.body).toEqual({ reason: 'Wrong change' });
    expect(api.to(`GET ${VERSIONS}`)).toHaveLength(2);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Put version 2 back' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('says so when nothing was changed', async () => {
    mockApi({ [`GET ${VERSIONS}`]: { current: 0, versions: [] } });
    show(<PlanHistory />);
    expect(await screen.findByText('Nothing has been changed yet.')).toBeInTheDocument();
  });
});

describe('PlanFile', () => {
  it('saves a file, and shows what another one changes before it is used', async () => {
    const files = savedFiles();
    const api = mockApi({ [`GET ${API}/settings/export`]: { kind: 'tracking-settings' }, [`POST ${IMPORT}`]: { changes: ['Days kept: not set to 60'], deletesOlder: true } });
    show(<PlanFile />);
    await userEvent.click(screen.getByRole('button', { name: 'Save as a file' }));
    await waitFor(() => expect(files).toHaveLength(1));
    const input = screen.getByLabelText('File of tracking settings');
    await userEvent.upload(input, file);
    const dialog = await screen.findByRole('dialog', { name: 'Use this file?' });
    expect(within(dialog).getByText('Days kept: not set to 60')).toBeInTheDocument();
    expect(within(dialog).getByText(/older ones are deleted for good/)).toBeInTheDocument();
    expect(api.to(`POST ${IMPORT}`)[0]!.body).toEqual({ file: { kind: 'tracking-settings' }, preview: true });
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Why' }), 'Same as the other one');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use it' }));
    await toast('The settings and rules of the file hold now.');
    expect(api.to(`POST ${IMPORT}`)[1]!.body).toEqual({ file: { kind: 'tracking-settings' }, reason: 'Same as the other one' });
    api.set(`POST ${IMPORT}`, { changes: ['Goal events: a to b'], deletesOlder: false });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.upload(input, file);
    expect(await screen.findByText('Goal events: a to b')).toBeInTheDocument();
    expect(screen.queryByText(/older ones are deleted for good/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('tells a file that changes nothing from one that is no such file', async () => {
    const api = mockApi({ [`POST ${IMPORT}`]: { changes: [], deletesOlder: false } });
    show(<PlanFile />);
    const input = screen.getByLabelText('File of tracking settings');
    await userEvent.upload(input, file);
    expect(await screen.findByText('Nothing in other.json is different from here.')).toBeInTheDocument();
    await userEvent.upload(input, new File(['not json'], 'x.json', { type: 'application/json' }));
    expect(await screen.findByText('This is not a file of tracking settings.')).toBeInTheDocument();
    api.set(`POST ${IMPORT}`, { status: 422, body: { error: 'Check the highlighted fields.' } });
    await userEvent.upload(input, file);
    expect(await screen.findByText('Check the highlighted fields.')).toBeInTheDocument();
    fireEvent.change(input, { target: { files: [] } });
  });

  it('starts over with a reason', async () => {
    const api = mockApi({ [`POST ${API}/settings/reset`]: { version: 5 } });
    show(<PlanFile />);
    await userEvent.click(screen.getByRole('button', { name: 'Reset settings and rules' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Reset settings and rules' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Why' }), 'Start clean');
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await toast('The tracking settings start over.');
    expect(api.to(`POST ${API}/settings/reset`)[0]!.body).toEqual({ reason: 'Start clean' });
  });
});
