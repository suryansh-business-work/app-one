import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { API, M, show, toast, window2 } from './fixtures.ts';
import { PeriodNotes } from './Notes.tsx';

const note = { id: 'n1', text: 'New prices', date: '2026-12-01', details: 'Up by a tenth' };

describe('PeriodNotes', () => {
  it('lists what happened, and takes a note away after asking', async () => {
    const api = mockApi({ [`GET ${API}/notes`]: { window: window2, notes: [note, { ...note, id: 'n2', text: 'Outage', details: '' }] }, [`DELETE ${M}/chart-notes/n1`]: { status: 204 } });
    show(<PeriodNotes query="days=30" />);
    expect(await screen.findByText('Up by a tenth')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove New prices' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(api.to(`DELETE ${M}/chart-notes/n1`)).toHaveLength(0);
    await userEvent.click(await screen.findByRole('button', { name: 'Remove New prices' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await toast('Note removed.');
    expect(api.to(`GET ${API}/notes`)).toHaveLength(2);
    api.set(`DELETE ${M}/chart-notes/n1`, { status: 403, body: { error: 'Not yours' } });
    await userEvent.click(await screen.findByRole('button', { name: 'Remove New prices' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Not yours')).toBeInTheDocument();
  });

  it('adds a note on the last day of the period', async () => {
    const api = mockApi({ [`GET ${API}/notes`]: { window: window2, notes: [] }, [`POST ${M}/chart-notes`]: { id: 'n3' } });
    show(<PeriodNotes query="days=30" />);
    expect(await screen.findByText(/None yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add a note' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText('Say what happened')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('What happened'), 'Sale began');
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await toast('Note saved.');
    expect(api.to(`POST ${M}/chart-notes`)[0]!.body).toEqual({ values: { text: 'Sale began', date: '2026-12-02', details: '' } });
    expect(api.to(`GET ${API}/notes`)).toHaveLength(2);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Add a note' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
