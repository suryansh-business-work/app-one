import { formatDate } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { definition, member, ME } from './fixtures.ts';
import { Goals, Reviews, Trainings } from './growth.tsx';

const page = (ui: ReactElement) => renderPage(ui, { definition, session: member });
const dialog = () => within(screen.getByRole('dialog'));

describe('My goals', () => {
  const active = record({ title: 'Launch the app', status: 'active', progress: 40, weight: 50, dueDate: '2026-12-31', kpi: 'Live in two shops', description: 'Both shops, one release', progressNote: 'Design is done', managerNote: 'Well on the way', managerBy: 'Meera Iyer' }, { id: 'g1' });
  const reached = record({ title: 'Learn Rust', status: 'completed', managerNote: 'Great' }, { id: 'g2' });

  it('shows how far each one is, with the manager’s note', async () => {
    mockApi({ [`GET ${ME}/records/goals`]: { items: [active, reached] } });
    page(<Goals title="Goals" />);
    expect(await screen.findByText('1 goal you work on.')).toBeInTheDocument();
    for (const text of ['Both shops, one release', '40%', '50%', formatDate('2026-12-31'), 'Design is done', 'Note by Meera Iyer', 'Well on the way', 'Note by the manager']) expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Progress of Learn Rust' })).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getAllByRole('button', { name: 'Report progress' })).toHaveLength(1);
  });

  it('reports progress, and that a goal is reached', async () => {
    const api = mockApi({ [`GET ${ME}/records/goals`]: { items: [active, record({ title: 'Just set', status: 'active' }, { id: 'g3' })] }, [`POST ${ME}/goals/g1/progress`]: { goal: active } });
    page(<Goals title="Goals" />);
    expect(await screen.findByText('2 goals you work on.')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Report progress' })[1]!);
    expect(dialog().getByLabelText(/How far you are/)).toHaveValue(0);
    await userEvent.click(dialog().getByRole('button', { name: 'Cancel' }));
    const open = () => userEvent.click(screen.getAllByRole('button', { name: 'Report progress' })[0]!);
    await open();
    await userEvent.clear(dialog().getByLabelText(/How far you are/));
    await userEvent.click(dialog().getByRole('button', { name: 'Save progress' }));
    expect(await dialog().findByText('Say how far you are.')).toBeInTheDocument();
    await userEvent.type(dialog().getByLabelText(/How far you are/), '101');
    expect(await dialog().findByText('Enter 100 or less')).toBeInTheDocument();
    await userEvent.clear(dialog().getByLabelText(/How far you are/));
    await userEvent.type(dialog().getByLabelText(/How far you are/), '60');
    await userEvent.click(dialog().getByRole('button', { name: 'Save progress' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${ME}/goals/g1/progress`)[0]!.body).toEqual({ progress: 60, note: 'Design is done', done: false });

    await open();
    await userEvent.click(dialog().getByRole('switch', { name: /I reached this goal/ }));
    expect(dialog().queryByLabelText(/How far you are/)).not.toBeInTheDocument();
    await userEvent.click(dialog().getByRole('button', { name: 'Save progress' }));
    await waitFor(() => expect(api.to(`POST ${ME}/goals/g1/progress`)).toHaveLength(2));
    expect(api.to(`POST ${ME}/goals/g1/progress`)[1]!.body).toMatchObject({ done: true });
  });

  it('says so when there are none', async () => {
    const api = mockApi({ [`GET ${ME}/records/goals`]: { status: 500, body: { error: 'Down' } } });
    page(<Goals title="Goals" />);
    expect(await screen.findByText('Down')).toBeInTheDocument();
    api.set(`GET ${ME}/records/goals`, { items: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('HR has not set you any goals yet.')).toBeInTheDocument();
  });
});

describe('My reviews', () => {
  const review = (status: string, more: object = {}) => record({ title: `Year ${status}`, status, dueDate: '2026-12-31', ...more }, { id: status });

  it('asks for my part, lets it be changed and shows the finished one', async () => {
    const finished = review('completed', { rating: 'meets', score: 8, reviewer: 'Meera Iyer', selfAssessment: 'I shipped it', managerAssessment: 'Solid work', actionPlan: 'Lead a project', goals: 'Ship', summary: 'A good year' });
    const api = mockApi({ [`GET ${ME}/records/reviews`]: { items: [review('not-started'), review('self-review'), review('manager-review', { selfAssessment: 'I did a lot' }), finished] }, [`POST ${ME}/reviews/manager-review/self`]: { review: finished } });
    page(<Reviews title="Reviews" />);
    expect(await screen.findByText('2 reviews wait for your part.')).toBeInTheDocument();
    for (const text of ['8 of 10', 'Solid work', 'Lead a project', 'A good year', 'Meera Iyer', 'Completed', 'With the manager']) expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Write my part' })).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Change my part' }));
    const box = dialog().getByRole('textbox');
    expect(box).toHaveValue('I did a lot');
    await userEvent.clear(box);
    await userEvent.type(box, 'Short');
    await userEvent.click(dialog().getByRole('button', { name: 'Send to my manager' }));
    expect(await dialog().findByText('Write at least 10 characters.')).toBeInTheDocument();
    await userEvent.type(box, ' but enough');
    await userEvent.click(dialog().getByRole('button', { name: 'Send to my manager' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${ME}/reviews/manager-review/self`)[0]!.body).toEqual({ assessment: 'Short but enough' });
  });

  it('closes without sending', async () => {
    mockApi({ [`GET ${ME}/records/reviews`]: { items: [review('self-review')] } });
    page(<Reviews title="Reviews" />);
    expect(await screen.findByText('1 review waits for your part.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Write my part' }));
    await userEvent.click(dialog().getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('My trainings', () => {
  it('shows them and takes a report', async () => {
    const open = record({ title: 'Fire safety', status: 'assigned', category: 'safety', provider: 'City school', dueDate: '2026-12-31', mandatory: true, link: 'https://learn.example.com' }, { id: 't1' });
    const done = record({ title: 'Figma', status: 'completed', completedOn: '2026-10-01', certificate: 'https://certs.example.com/1', note: 'Useful' }, { id: 't2' });
    const api = mockApi({ [`GET ${ME}/records/trainings`]: { items: [open, done] }, [`POST ${ME}/trainings/t1/status`]: {}, [`POST ${ME}/trainings/t2/status`]: {} });
    page(<Trainings title="Trainings" />);
    expect(await screen.findByText('1 training to finish.')).toBeInTheDocument();
    expect(screen.getByText('Safety')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the training' })).toHaveAttribute('href', 'https://learn.example.com');
    expect(screen.getByRole('link', { name: 'Open my certificate' })).toHaveAttribute('href', 'https://certs.example.com/1');
    await userEvent.click(screen.getByRole('button', { name: 'Report' }));
    await userEvent.click(dialog().getByRole('radio', { name: 'I finished it' }));
    await userEvent.type(dialog().getByLabelText('Link to the certificate'), 'certificate');
    await userEvent.click(dialog().getByRole('button', { name: 'Save' }));
    expect(await dialog().findByText('Enter a full link starting with https://')).toBeInTheDocument();
    await userEvent.clear(dialog().getByLabelText('Link to the certificate'));
    await userEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${ME}/trainings/t1/status`)[0]!.body).toEqual({ status: 'completed', certificate: '', note: '' });
    // A finished one stays finished.
    await userEvent.click(screen.getByRole('button', { name: 'Add a certificate or note' }));
    expect(dialog().getByRole('radio', { name: 'I started it' })).toBeDisabled();
    expect(dialog().getByRole('radio', { name: 'I finished it' })).toBeChecked();
  });
});
