import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { API, choices, definition, flaky, history, M, member, page, PROJECTS } from './fixtures.ts';
import { Flaky, reasons } from './Flaky.tsx';

const open = (path = '/o/acme/flaky') => renderPage(<Flaky title="Flaky tests" />, { definition, session: member, path });
const base = { ...PROJECTS, [`GET ${API}/run-choices`]: choices };

describe('Flaky tests', () => {
  it('says why a test counts', () => {
    expect(reasons(flaky)).toBe('Passed only on a retry 1x, passed and failed on the same commit 2x, changed result 4x');
    expect(reasons({ ...flaky, retries: 0, mixed: 0 })).toBe('Changed result 4x');
    expect(reasons({ ...flaky, mixed: 0, flips: 0 })).toBe('Passed only on a retry 1x');
  });

  it('lists them for a project, filtered by kind and branch, and opens a history', async () => {
    const api = mockApi({ ...base, [`GET ${API}/flaky`]: { runs: 12, items: [flaky] }, [`GET ${API}/history/k3`]: { ...history, bug: null, file: '', results: [] } });
    open('/o/acme/flaky?project=p2');
    expect(await screen.findByText('opens the menu')).toBeInTheDocument();
    expect(screen.getByText('Read from the newest 12 runs.')).toBeInTheDocument();
    expect(screen.getByText('25%')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Newest results: failed, passed on a retry, skipped' })).toBeInTheDocument();
    for (const [label, option] of [['Kind', 'Unit'], ['Branch', 'feature']] as const) {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
      await userEvent.click(await screen.findByRole('option', { name: option }));
    }
    await waitFor(() => expect(Object.fromEntries(api.to(`GET ${API}/flaky`).at(-1)!.query)).toEqual({ project: 'p2', kind: 'unit', branch: 'feature' }));
    await userEvent.click(await screen.findByText('opens the menu'));
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('No results are kept for this test.')).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('says when the history cannot be read', async () => {
    mockApi({ ...base, [`GET ${API}/flaky`]: { runs: 12, items: [flaky] }, [`GET ${API}/history/k3`]: { status: 500, body: { error: 'No history now.' } } });
    open();
    await userEvent.click(await screen.findByText('opens the menu'));
    expect(await screen.findByText('No history now.')).toBeInTheDocument();
  });

  it('says when there are none, when loading fails, and when there is no project', async () => {
    const api = mockApi({ ...base, [`GET ${API}/flaky`]: { status: 500, body: { error: 'Try later.' } } });
    const first = open();
    expect(await screen.findByText('Try later.')).toBeInTheDocument();
    api.set(`GET ${API}/flaky`, { runs: 0, items: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No flaky tests/)).toBeInTheDocument();
    first.unmount();
    api.set(`GET ${M('projects')}`, page([]));
    const second = open();
    expect(await screen.findByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/o/acme/projects');
    second.unmount();
    api.set(`GET ${M('projects')}`, { status: 500, body: { error: 'No projects now.' } });
    open();
    expect(await screen.findByText('No projects now.')).toBeInTheDocument();
  });
});
