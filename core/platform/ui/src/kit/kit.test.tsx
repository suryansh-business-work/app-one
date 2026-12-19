import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../api.ts';
import { mockApi, renderPage } from '../testing.tsx';
import { request } from '../api.ts';
import { Empty, Loading, Problem } from './display.tsx';
import { FormDialog } from './FormDialog.tsx';
import { MonthCalendar } from './MonthCalendar.tsx';
import { canMove, descendants, TreeEditor, type TreeNode } from './TreeEditor.tsx';
import { check } from './validation.ts';
import { Wizard } from './Wizard.tsx';

const nodes: TreeNode[] = [
  { id: 'ceo', parentId: null, title: 'CEO' },
  { id: 'cto', parentId: 'ceo', title: 'CTO', subtitle: 'Engineering' },
  { id: 'dev', parentId: 'cto', title: 'Developer', muted: true, badge: 'Vacant' },
  { id: 'cfo', parentId: 'ceo', title: 'CFO' },
];

describe('TreeEditor', () => {
  it('never moves a node into its own branch', () => {
    expect([...descendants(nodes, 'ceo')].sort()).toEqual(['cfo', 'cto', 'dev']);
    expect(canMove(nodes, 'cto', 'dev')).toBe(false);
    expect(canMove(nodes, 'cto', 'cto')).toBe(false);
    expect(canMove(nodes, 'dev', 'cfo')).toBe(true);
    expect(canMove(nodes, 'dev', null)).toBe(true);
  });

  it('nests children, selects on click and adds under a card', async () => {
    const onSelect = vi.fn();
    const onAdd = vi.fn();
    renderPage(<TreeEditor nodes={nodes} onSelect={onSelect} onAdd={onAdd} selected="cto" />);
    const cto = screen.getByRole('button', { name: 'CTO' });
    expect(cto).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Developer' }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'dev' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add under CFO' }));
    expect(onAdd).toHaveBeenCalledWith('cfo');
    await userEvent.click(screen.getByRole('button', { name: 'Add at top' }));
    expect(onAdd).toHaveBeenLastCalledWith(null);
    expect(screen.getByText('Vacant')).toBeInTheDocument();
  });

  it('says when there is nothing to show', () => {
    renderPage(<TreeEditor nodes={[]} empty="No seats yet." />);
    expect(screen.getByText('No seats yet.')).toBeInTheDocument();
  });
});

describe('Wizard', () => {
  it('checks each step before moving on and submits at the end', async () => {
    let name = '';
    const onSubmit = vi.fn();
    renderPage(
      <Wizard
        submitLabel="Hire"
        onSubmit={onSubmit}
        steps={[
          { label: 'Person', content: <input aria-label="Name" onChange={(e) => { name = e.target.value; }} />, validate: () => name.length > 0 },
          { label: 'Pay', content: <p>Pay step</p>, optional: true },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.queryByText('Pay step')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Name'), 'Asha');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Pay step')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hire' }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('shows a failed submit and stays', async () => {
    renderPage(<Wizard submitLabel="Save" onSubmit={() => { throw new Error('The server said no'); }} steps={[{ label: 'Only', content: <p>x</p> }]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The server said no')).toBeInTheDocument();
  });
});

describe('FormDialog', () => {
  it('passes server field errors on and shows the message', async () => {
    const onFieldErrors = vi.fn();
    renderPage(
      <FormDialog title="Hold salary" onClose={() => {}} onFieldErrors={onFieldErrors} onSubmit={() => { throw new ApiError(422, 'Check the highlighted fields.', { reason: 'Say why' }); }}>
        <p>fields</p>
      </FormDialog>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Check the highlighted fields.')).toBeInTheDocument();
    expect(onFieldErrors).toHaveBeenCalledWith({ reason: 'Say why' });
  });
});

describe('MonthCalendar', () => {
  it('puts events on their days, shades weekly offs and changes month', async () => {
    const onMonth = vi.fn();
    renderPage(<MonthCalendar month="2026-12" onMonth={onMonth} weeklyOffs={[0, 6]} events={[{ id: 'h', from: '2026-12-25', to: '2026-12-25', title: 'Christmas' }, { id: 'l', from: '2026-12-21', to: '2026-12-22', title: 'Asha on leave', tone: 'violet' }]} />);
    expect(screen.getByText('Christmas').closest('[role="gridcell"]')).toHaveTextContent(/^25/);
    expect(screen.getAllByText('Asha on leave').map((e) => e.closest('[role="gridcell"]')?.getAttribute('data-day'))).toEqual(['2026-12-21', '2026-12-22']);
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(onMonth).toHaveBeenCalledWith('2027-01');
  });
});

describe('check and mockApi', () => {
  it('maps zod issues to field paths', () => {
    const schema = z.object({ name: z.string().min(1, 'Name it'), lines: z.array(z.object({ amount: z.number().positive('Above zero') })) });
    const result = check(schema, { name: '', lines: [{ amount: 0 }] });
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual({ name: 'Name it', 'lines.0.amount': 'Above zero' });
    expect(check(schema, { name: 'x', lines: [] }).ok).toBe(true);
  });

  it('answers by method and path and records the calls', async () => {
    const api = mockApi({ 'POST /api/o/acme/x': (call: { body: unknown }) => ({ echoed: call.body }), 'GET /api/o/acme/y': { status: 403, body: { error: 'No' } } });
    expect(await request('/api/o/acme/x?a=1', { method: 'POST', body: { n: 1 } })).toEqual({ echoed: { n: 1 } });
    await expect(request('/api/o/acme/y')).rejects.toThrow('No');
    expect(api.to('POST /api/o/acme/x')[0]?.query.get('a')).toBe('1');
  });
});

describe('Loading, Problem and Empty', () => {
  it('show a spinner, a failed load with a retry, and an empty line', async () => {
    const retry = vi.fn();
    renderPage(
      <>
        <Loading label="Loading payslips" />
        <Problem error={new Error('Server down')} retry={retry} />
        <Problem error={new Error('')} />
        <Empty>Nothing yet.</Empty>
      </>,
    );
    expect(screen.getByRole('progressbar', { name: 'Loading payslips' })).toBeInTheDocument();
    expect(screen.getByText('Server down')).toBeInTheDocument();
    expect(screen.getByText('This could not be loaded. Try again.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByText('Nothing yet.')).toBeInTheDocument();
  });
});
