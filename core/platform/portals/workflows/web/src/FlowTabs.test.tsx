import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, catalog, drawing, figures, fill, flow, live, pick } from './fixtures.ts';
import { Details, Insights, Versions } from './FlowTabs.tsx';

const FLOW = `${API}/flows/w1`;
const props = (over = {}) => ({ flow: flow(), catalog, org: 'acme', onSaved: vi.fn(), ...over });
const again = () => userEvent.click(screen.getByRole('button', { name: /again|retry/i }));

describe('versions', () => {
  const REVISIONS = `GET ${FLOW}/revisions`;
  const items = [
    { number: 3, note: 'Asks first', by: 'asha@acme.com', at: '2026-12-02T10:00:00Z', steps: 3, live: false },
    { number: 2, note: '', by: 'dev@acme.com', at: '2026-12-01T10:00:00Z', steps: 2, live: true },
  ];

  it('are listed, shown and brought back', async () => {
    const old = { drawing: drawing() };
    const api = mockApi({ [REVISIONS]: { items }, [`GET ${FLOW}/revisions/2`]: old, [`GET ${FLOW}/revisions/3`]: old, [`POST ${FLOW}/restore`]: flow({ revision: 4 }) });
    const p = props();
    renderPage(<Versions {...p} />);
    expect(await screen.findByText('Asks first')).toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Look at 3' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Tell sales' }));
    expect(screen.queryByRole('button', { name: 'Bring it back' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByText('Version 3')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Look at 2' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Bring it back' }));
    await waitFor(() => expect(p.onSaved).toHaveBeenCalledWith(expect.objectContaining({ revision: 4 })));
    expect(api.to(`POST ${FLOW}/restore`)[0].body).toEqual({ number: 2 });
    await waitFor(() => expect(api.to(REVISIONS)).toHaveLength(2));
  });

  it('say what went wrong', async () => {
    const api = mockApi({ [REVISIONS]: { status: 500, body: { error: 'Broken' } } });
    const p = props();
    renderPage(<Versions {...p} />);
    expect(await screen.findByText('Broken')).toBeInTheDocument();
    api.set(REVISIONS, { items });
    await again();
    await userEvent.click(await screen.findByRole('button', { name: 'Look at 2' }));
    expect(await screen.findByText(/No mock for GET .*revisions\/2/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Bring it back' }));
    expect(await screen.findByText(/No mock for POST/)).toBeInTheDocument();
    expect(p.onSaved).not.toHaveBeenCalled();
  });
});

describe('figures', () => {
  const FIGURES = `GET ${FLOW}/figures`;

  it('say how far it can be trusted, and how each step did', async () => {
    const api = mockApi({ [FIGURES]: figures() });
    renderPage(<Insights {...props()} />);
    expect(await screen.findByText('83%')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Figures of the steps' })).getByText('1.5 s')).toBeInTheDocument();
    await pick('Over', '7 days');
    await waitFor(() => expect(api.calls.at(-1)!.query.get('days')).toBe('7'));
  });

  it('can be empty or fail', async () => {
    const api = mockApi({ [FIGURES]: { status: 500, body: { error: 'Broken' } } });
    renderPage(<Insights {...props()} />);
    expect(await screen.findByText('Broken')).toBeInTheDocument();
    api.set(FIGURES, figures({ runs: 0, score: null, success: null, rating: null, steps: {} }));
    await again();
    expect(await screen.findByText('No step has run in this time.')).toBeInTheDocument();
  });
});

describe('details', () => {
  const STAFF = `GET ${API}/staff`;
  const SAVE = `PUT ${FLOW}`;
  const staff = { items: [{ email: 'asha@acme.com', name: 'Asha Rao', role: 'member' }, { email: 'dev@acme.com', name: 'Dev Shah', role: 'admin' }] };
  const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  it('are shown and changed', async () => {
    const api = mockApi({ [STAFF]: staff, [SAVE]: flow() });
    const p = props({ flow: flow({ live: live({ revision: 2 }) }) });
    renderPage(<Details {...p} />);
    expect(screen.getByText('2, for dev@acme.com')).toBeInTheDocument();
    expect(screen.getByText('Sales')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fill(/^Name/, 'Triage');
    await userEvent.click(screen.getByRole('combobox', { name: 'Owner' }));
    await userEvent.click(await screen.findByRole('option', { name: /Dev Shah/ }));
    await pick('Category', 'None');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(p.onSaved).toHaveBeenCalled());
    expect(api.to(SAVE)[0].body).toEqual({ name: 'Triage', goal: 'Answer fast', description: 'Sorts new leads', owner: 'dev@acme.com', category: '' });
    await gone();
  });

  it('say what is wrong, and can be closed', async () => {
    const api = mockApi({ [STAFF]: staff, [SAVE]: { status: 422, body: { error: 'Check the fields.', fields: { name: 'Give it a name.', owner: 'Not a colleague.' } } } });
    const bare = flow();
    bare.workflow.values = { name: 'X', status: 'draft', starts: [] };
    renderPage(<Details {...props({ flow: bare })} />);
    expect(screen.getAllByText('—')).toHaveLength(5);
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Give it a name.')).toBeInTheDocument();
    expect(screen.getByText('Not a colleague.')).toBeInTheDocument();
    expect((api.to(SAVE)[0].body as { owner: string }).owner).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await gone();
  });

  it('can have no owner', async () => {
    const api = mockApi({ [STAFF]: staff, [SAVE]: flow() });
    renderPage(<Details {...props()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.clear(screen.getByRole('combobox', { name: 'Owner' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect((api.to(SAVE)[0].body as { owner: string }).owner).toBe(''));
  });

  it('are only to read for others', () => {
    mockApi({});
    renderPage(<Details {...props({ flow: flow({ may: { edit: false, manage: false, run: false } }) })} />);
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });
});
