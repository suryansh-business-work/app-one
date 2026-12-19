import { mockApi, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Health, PortalSource, Settings as Values } from './api.ts';
import { API, AT, definition, toasts } from './fixtures.ts';
import { Settings } from './Settings.tsx';
import { Sources } from './Sources.tsx';
import { Usage } from './Usage.tsx';

const session = sessionAs('intel');
const member = sessionAs('intel', 'member');

const crm: PortalSource = {
  id: 'crm', name: 'CRM', on: true, url: 'https://crm.example.com', records: 12, leftOut: ['Email assets'], lastEventAt: AT, lastSnapshotAt: AT,
  modules: [{ id: 'deals', name: 'Deals', records: 12, own: true, lastEventAt: AT }, { id: 'leads', name: 'Leads', records: 0, own: false, lastEventAt: null }],
};
const hr: PortalSource = { ...crm, id: 'hr', name: 'HR', on: false, url: '', records: 0, leftOut: [], modules: [], lastEventAt: null, lastSnapshotAt: null };
const health = (more: Partial<Health> = {}): Health => ({ events: 'ok', ai: { state: 'ok', message: 'gpt-x', at: AT }, lastEventAt: AT, records: 12, passages: 40, suspicious: 1, outdated: 0, ...more });
const job = { id: 'j1', kind: 'reindex', label: 'Writing the search index again', url: '', status: 'completed', total: 12, succeeded: 12, failed: 0, percent: 1, failures: [], stats: {}, params: {}, result: null };

describe('Sources', () => {
  const list = (more = {}) => ({ sources: [crm, hr], events: true, askedAt: null, manager: true, ...more });
  const show = (who = session) => renderPage(<Sources title="Sources" />, { definition, session: who });

  it('shows how fresh each source is and switches it', async () => {
    const calls = mockApi({ [`GET ${API}/sources`]: list(), [`GET ${API}/health`]: health({ outdated: 2 }), [`PUT ${API}/sources/crm`]: {}, [`PUT ${API}/sources/hr`]: { status: 403, body: { error: 'Admins only.' } } });
    const said = toasts();
    show();
    expect(await screen.findByText('Never read: Email assets')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '12 records' })).toHaveAttribute('href', '/o/acme/records?portal=crm');
    expect(screen.getByRole('link', { name: 'Open CRM' })).toHaveAttribute('href', 'https://crm.example.com');
    expect(screen.getByText('Only your own: Deals')).toBeInTheDocument();
    expect(screen.getByText('Switched off: nobody finds its records.')).toBeInTheDocument();
    expect(await screen.findByText(/2 records wait to be written/)).toBeInTheDocument();
    expect(screen.getByText('Connected')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: 'CRM as a source' }));
    await waitFor(() => expect(said).toContain('Nobody finds records of CRM now.'));
    expect(calls.to(`PUT ${API}/sources/crm`)[0]?.body).toEqual({ on: false });
    await userEvent.click(screen.getByRole('switch', { name: 'HR as a source' }));
    await waitFor(() => expect(said).toContain('Admins only.'));
    calls.set(`PUT ${API}/sources/hr`, {});
    await userEvent.click(screen.getByRole('switch', { name: 'HR as a source' }));
    await waitFor(() => expect(said).toContain('HR is a source again.'));
  }, 20_000);

  it('asks the portals, checks the AI and writes the index again', async () => {
    const calls = mockApi({
      [`GET ${API}/sources`]: list({ askedAt: AT }), [`GET ${API}/health`]: health({ events: 'down', ai: { state: 'unknown', message: '', at: null } }),
      [`POST ${API}/sources/ask`]: { status: 429, body: { error: 'Wait ten minutes.' } }, [`POST ${API}/ai/check`]: { state: 'connect', message: '', at: AT },
      [`POST ${API}/sources/rebuild`]: { ...job, status: 'running' }, 'GET /api/o/acme/jobs/j1': { ...job, status: 'running', succeeded: 3, percent: 0.25 },
    });
    const said = toasts();
    show();
    expect(await screen.findByText('Not used yet')).toBeInTheDocument();
    expect(screen.getByText('No connection')).toBeInTheDocument();
    expect(screen.getByText(/Records from before Intel listened.*Last asked/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ask for older records' }));
    await waitFor(() => expect(said).toContain('Wait ten minutes.'));
    calls.set(`POST ${API}/sources/ask`, { askedAt: AT });
    await userEvent.click(screen.getByRole('button', { name: 'Ask for older records' }));
    await waitFor(() => expect(said).toContain('The portals were asked. What they send appears here.'));
    calls.set(`GET ${API}/health`, health({ ai: { state: 'connect', message: '', at: AT } }));
    await userEvent.click(screen.getByRole('button', { name: 'Check the AI' }));
    expect(await screen.findByText('No answer')).toBeInTheDocument();
    const rebuild = () => userEvent.click(screen.getByRole('button', { name: 'Write the index again' }));
    await rebuild();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.to(`POST ${API}/sources/rebuild`)).toHaveLength(0);
    await rebuild();
    await userEvent.click(await screen.findByRole('button', { name: 'Write again' }));
    expect(await screen.findByText('Writing the search index again')).toBeInTheDocument();
    const before = calls.to(`GET ${API}/health`).length;
    calls.set('GET /api/o/acme/jobs/j1', job);
    await waitFor(() => expect(calls.to(`GET ${API}/health`).length).toBeGreaterThan(before), { timeout: 8000 });
  }, 30_000);

  it('shows a person only what is theirs, and says when it runs without events', async () => {
    const calls = mockApi({ [`GET ${API}/sources`]: list({ manager: false, sources: [crm], events: false }) });
    const view = show(member);
    expect(await screen.findByText(/runs without events/)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask for older records' })).not.toBeInTheDocument();
    expect(calls.to(`GET ${API}/health`)).toHaveLength(0);
    view.unmount();
    calls.set(`GET ${API}/sources`, list({ manager: false, sources: [] }));
    show(member);
    expect(await screen.findByText(/You cannot open a portal Intel reads from/)).toBeInTheDocument();
  });

  it('says when it does not load', async () => {
    const calls = mockApi({ [`GET ${API}/sources`]: { status: 500, body: { error: 'Sources are down.' } }, [`GET ${API}/health`]: { status: 500, body: { error: 'Health is down.' } } });
    show();
    expect(await screen.findByText('Sources are down.')).toBeInTheDocument();
    calls.set(`GET ${API}/sources`, list());
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Health is down.')).toBeInTheDocument();
  });
});

describe('Usage', () => {
  const figures = {
    kpis: [{ id: 'answered', label: 'Questions answered', value: 7, format: 'number', hint: 'With sources' }],
    charts: [{ id: 'per-day', title: 'Questions per day', type: 'line', labels: ['18 Dec'], series: [{ name: 'Questions', data: [7] }], format: 'number', description: '' }],
  };

  it('shows the figures and the log of questions', async () => {
    mockApi({ 'GET /api/o/acme/summary': figures, 'GET /api/o/acme/m/questions': { items: [], total: 0, page: 1, pageSize: 25 } });
    const view = renderPage(<Usage title="Usage" />, { definition, session });
    expect(await screen.findByText('Questions answered')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByText(/Every question of your organization/)).toBeInTheDocument();
    expect(screen.getByText('Questions')).toBeInTheDocument();
    view.unmount();
    renderPage(<Usage title="Usage" />, { definition, session: member });
    expect(await screen.findByText(/Your own questions/)).toBeInTheDocument();
  });

  it('says when the figures do not load', async () => {
    mockApi({ 'GET /api/o/acme/summary': { status: 500, body: { error: 'Figures are down.' } } });
    renderPage(<Usage title="Usage" />, { definition: { ...definition, modules: [] }, session });
    expect(await screen.findByText('Figures are down.')).toBeInTheDocument();
  });
});

describe('Settings', () => {
  const values: Values = { assistantName: 'Intel', instructions: '', suggestions: ['Open deals?'], depth: 'quick', leaveOutSuspicious: true, membersAsk: true, memberPortals: [], dailyQuestions: 0, sourcesOff: [], membersPublish: true, version: 3 };
  const prompt = (depth: string, model: string | null) => ({ key: `intel.answer.${depth}`, name: depth, description: `About ${depth}`, content: 'Text', model, enabled: true, version: 1 });
  const AI = '/api/o/acme/ai';
  const routes = () => ({
    [`GET ${API}/settings`]: values, [`GET ${API}/sources`]: { sources: [crm], events: true, askedAt: null, manager: true },
    [`GET ${AI}/settings`]: { enabled: true, version: 4, orgCalls: 9 }, [`GET ${AI}/prompts/intel.answer.quick`]: prompt('quick', null), [`GET ${AI}/prompts/intel.answer.thorough`]: prompt('thorough', 'gpt-big'),
  });

  it('saves how the assistant answers and who may ask', async () => {
    // A portal that is no source any more is still named, so that it can be taken out.
    const calls = mockApi({ ...routes(), [`GET ${API}/settings`]: { ...values, memberPortals: ['old'] }, [`PUT ${API}/settings`]: { status: 422, body: { error: 'Check the marked fields.', fields: { assistantName: 'That name is taken.' } } } });
    const said = toasts();
    renderPage(<Settings title="Settings" />, { definition, session });
    const name = await screen.findByRole('textbox', { name: 'Name' });
    expect(screen.getByRole('combobox', { name: /Sources for members/ })).toHaveTextContent('old');
    fireEvent.change(name, { target: { value: '' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Use 1 to 40 characters.')).toBeInTheDocument();
    fireEvent.change(name, { target: { value: 'Boss' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('That name is taken.')).toBeInTheDocument();
    expect(screen.getByText('Check the marked fields.')).toBeInTheDocument();
    fireEvent.change(name, { target: { value: 'Guru' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Instructions' }), { target: { value: 'Be short.' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Questions to start with' }), { target: { value: 'A?\nB?' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Questions per person and day' }), { target: { value: '20' } });
    await userEvent.click(screen.getByRole('combobox', { name: 'Depth of a new question' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Thorough' }));
    await userEvent.click(screen.getByRole('switch', { name: /Members may ask/ }));
    await userEvent.click(screen.getByRole('switch', { name: /Leave records out/ }));
    await userEvent.click(screen.getByRole('switch', { name: /Members may write library notes/ }));
    await userEvent.click(screen.getByRole('combobox', { name: /Sources for members/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'CRM' }));
    await userEvent.keyboard('{Escape}');
    const wanted = { ...values, assistantName: 'Guru', instructions: 'Be short.', suggestions: ['A?', 'B?'], depth: 'thorough', membersAsk: false, leaveOutSuspicious: false, membersPublish: false, memberPortals: ['old', 'crm'], dailyQuestions: 20 };
    calls.set(`PUT ${API}/settings`, { ...wanted, version: 4 });
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(said).toContain('Settings saved.'));
    expect(calls.to(`PUT ${API}/settings`).at(-1)?.body).toEqual(wanted);
    calls.set(`PUT ${API}/settings`, () => { throw new Error('No connection.'); });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('No connection.')).toBeInTheDocument();
    expect(calls.to(`PUT ${API}/settings`).at(-1)?.body).toMatchObject({ version: 4 });
  }, 20_000);

  it('chooses the models and switches the AI off and on', async () => {
    const calls = mockApi({ ...routes(), [`PUT ${AI}/settings`]: { enabled: false, version: 5 }, [`PUT ${AI}/prompts/intel.answer.quick`]: { status: 409, body: { error: 'Someone changed it.' } } });
    const said = toasts();
    renderPage(<Settings title="Settings" />, { definition, session });
    expect(await screen.findByRole('textbox', { name: 'Model for thorough questions' })).toHaveValue('gpt-big');
    const quick = await screen.findByRole('textbox', { name: 'Model for quick questions' });
    const save = screen.getAllByRole('button', { name: 'Save model' })[0]!;
    expect(save).toBeDisabled();
    await userEvent.type(quick, 'gpt-small ');
    await userEvent.click(save);
    await waitFor(() => expect(said).toContain('Someone changed it.'));
    expect(quick).toHaveValue('gpt-small ');
    calls.set(`PUT ${AI}/prompts/intel.answer.quick`, prompt('quick', 'gpt-small'));
    calls.set(`GET ${AI}/prompts/intel.answer.quick`, prompt('quick', 'gpt-small'));
    await userEvent.click(save);
    await waitFor(() => expect(quick).toHaveValue('gpt-small'));
    expect(calls.to(`PUT ${AI}/prompts/intel.answer.quick`).at(-1)?.body).toEqual({ content: 'Text', model: 'gpt-small', enabled: true, version: 1 });
    const use = screen.getByRole('switch', { name: 'The AI answers questions' });
    calls.set(`GET ${AI}/settings`, { enabled: false, version: 5 });
    await userEvent.click(use);
    await waitFor(() => expect(said).toContain('The AI is off. Search still works.'));
    expect(calls.to(`PUT ${AI}/settings`)[0]?.body).toEqual({ enabled: false, version: 4, orgCalls: 9 });
    await waitFor(() => expect(use).not.toBeChecked());
    await userEvent.click(use);
    await waitFor(() => expect(said).toContain('The AI answers again.'));
  }, 20_000);

  it('is for owners and admins, and says when it does not load', async () => {
    const calls = mockApi({});
    const view = renderPage(<Settings title="Settings" />, { definition, session: member });
    expect(screen.getByText(/Only owners and admins/)).toBeInTheDocument();
    expect(calls.calls).toHaveLength(0);
    view.unmount();
    renderPage(<Settings title="Settings" />, { definition, session });
    const problems = await waitFor(() => {
      const found = screen.getAllByRole('alert');
      expect(found).toHaveLength(4);
      return found;
    });
    for (const [key, answer] of Object.entries(routes())) calls.set(key, answer);
    for (const p of problems) await userEvent.click(within(p).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('Intel');
  });
});
