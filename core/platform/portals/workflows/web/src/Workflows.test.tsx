import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { Template } from './api.ts';
import { admin, API, catalog, drawing, fill, flow, flowRow, findDrawn } from './fixtures.ts';
import { Workflows } from './Workflows.tsx';

const FLOWS = `${API}/flows`;
const Where = () => <output>{useLocation().pathname}</output>;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const template = (id: string, name: string): Template => ({ id, name, description: `${name} for you`, goal: '', category: 'sales', needs: ['A CRM.', 'An email provider.'], drawing: drawing() });

function show(routes: Record<string, unknown> = {}, path = '/o/acme/workflows') {
  const items = [
    flowRow('w1', 'Lead triage'), flowRow('w2', 'Welcome', { figures: null }),
    flowRow('w3', 'Bills', { figures: { runs: 2, succeeded: 2, failed: 0, open: 0, lastStatus: 'succeeded', lastAt: null } }),
  ];
  const api = mockApi({
    [`GET ${FLOWS}`]: { items, mayManage: true }, [`GET ${API}/flow-catalog`]: catalog, [`GET ${FLOWS}/w1`]: flow(),
    [`GET ${API}/flow-templates`]: { items: [template('t1', 'Triage'), template('t2', 'Follow up')] }, ...routes,
  });
  renderPage(<><Workflows title="Workflows" /><Where /></>, { session: admin, path });
  return api;
}

describe('the list of workflows', () => {
  it('shows how each did and opens one', async () => {
    show();
    expect(await screen.findByText('75%')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getAllByText('by hand, on events')).toHaveLength(3);
    await userEvent.click(screen.getByText('Lead triage'));
    expect(screen.getByText('/o/acme/workflows/w1')).toBeInTheDocument();
  });

  it('can be empty or fail', async () => {
    const api = show({ [`GET ${FLOWS}`]: { status: 500, body: { error: 'Broken' } } });
    expect(await screen.findByText('Broken')).toBeInTheDocument();
    api.set(`GET ${FLOWS}`, { items: [], mayManage: true });
    await userEvent.click(button(/again|retry/i));
    expect(await screen.findByText(/No workflows yet/)).toBeInTheDocument();
  });

  it('opens the one in the address', async () => {
    show({}, '/o/acme/workflows/w1');
    expect(await screen.findByRole('heading', { name: 'Lead triage', level: 1 })).toBeInTheDocument();
  });
});

describe('a new workflow', () => {
  const create = `POST ${FLOWS}`;
  const open = async () => userEvent.click(await screen.findByRole('button', { name: 'New workflow' }));

  it('starts from a template, with a look at it first', async () => {
    const api = show({ [create]: flow() });
    await open();
    const followUp = await screen.findByRole('button', { name: /^Follow up/ });
    await userEvent.click(button('Create'));
    expect(await screen.findByText('Pick a template.')).toBeInTheDocument();
    await userEvent.click(followUp);
    expect(button(/^Follow up/)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('It needs: A CRM. An email provider.')).toBeInTheDocument();
    fireEvent.click(await findDrawn('Tell sales'));
    await userEvent.click(button('Create'));
    await waitFor(() => expect(api.to(create)[0].body).toEqual({ name: '', template: 't2' }));
    expect(await screen.findByText('/o/acme/workflows/w1')).toBeInTheDocument();
  });

  it('says when templates cannot be read, and can be left', async () => {
    const api = show({ [`GET ${API}/flow-templates`]: { status: 500, body: { error: 'Broken' } } });
    await open();
    expect(await screen.findByText('Broken')).toBeInTheDocument();
    api.set(`GET ${API}/flow-templates`, { items: [] });
    await userEvent.click(button(/again|retry/i));
    await waitFor(() => expect(screen.queryByText('Broken')).not.toBeInTheDocument());
    await userEvent.click(button('Cancel'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('is drawn by AI, seen and then made', async () => {
    const draft = { name: 'Triage by AI', description: 'Sorts leads', drawing: drawing(), issues: [] };
    const drafts = `POST ${API}/flow-drafts`;
    const api = show({ [drafts]: draft, [create]: flow() });
    await open();
    await userEvent.click(button('A description, drawn by AI'));
    await userEvent.click(button('Draw it'));
    expect(await screen.findByText('Say it in at least 10 characters.')).toBeInTheDocument();
    fill('What should happen', 'Sort new leads and tell sales');
    await userEvent.click(button('Draw it'));
    expect(await screen.findByText('Triage by AI: Sorts leads')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Triage by AI');
    // Another description needs another drawing; a name that was given stays.
    fill('What should happen', 'Sort new leads and tell the owner');
    api.set(drafts, { ...draft, name: 'Other', issues: [{ node: 'mail', level: 'error', message: 'x' }] });
    await userEvent.click(button('Draw it'));
    expect(await screen.findByText(/^Other: 1 to look at/)).toBeInTheDocument();
    await userEvent.click(button('Create'));
    await waitFor(() => expect(api.to(create)[0].body).toMatchObject({
      name: 'Triage by AI', description: 'Sorts leads', goal: 'Sort new leads and tell the owner', drawing: { nodes: [{ id: 'start' }, {}, {}] },
    }));
  });

  it('can start empty, but not without a name', async () => {
    const api = show({ [create]: { status: 422, body: { error: 'Check the fields.', fields: { name: 'Another one has this name.' } } } });
    await open();
    await userEvent.click(button('Nothing'));
    await userEvent.click(button('Nothing'));
    fill(/^Name/, ' ');
    await userEvent.click(button('Create'));
    expect(await screen.findByText('Give it a name.')).toBeInTheDocument();
    fill(/^Name/, 'Mine');
    await userEvent.click(button('Create'));
    expect(await screen.findByText('Another one has this name.')).toBeInTheDocument();
    expect(api.to(create).map((c) => c.body)).toEqual([{ name: 'Mine' }]);
  });
});
