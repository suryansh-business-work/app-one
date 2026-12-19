import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ExportButton } from './Exports.tsx';
import { API, member, savedFiles, show, toast } from './fixtures.ts';

const FILE = `GET ${API}/export/events`;
const choose = async (format: string) => {
  await userEvent.click(await screen.findByRole('button', { name: 'Export' }));
  await userEvent.click(screen.getByRole('menuitem', { name: format }));
};

describe('ExportButton', () => {
  it('saves what the page shows, and says when the file was cut', async () => {
    const files = savedFiles();
    let cut = false;
    const api = mockApi({ [FILE]: () => new Response('Time,Event', { headers: cut ? { 'x-export-truncated': '1' } : {} }) });
    show(<ExportButton what="events" query="days=7&name=purchase" />);
    await choose('CSV');
    await waitFor(() => expect(files).toHaveLength(1));
    const { query } = api.calls[0]!;
    expect([query.get('days'), query.get('name'), query.get('format')]).toEqual(['7', 'purchase', 'csv']);
    cut = true;
    await choose('Excel');
    await toast(/The file was cut/);
    expect(api.calls.at(-1)?.query.get('format')).toBe('xlsx');
  });

  it('says why an export failed', async () => {
    const answers: unknown[] = [{ status: 403, body: { error: 'Only owners can export.' } }, { status: 502, body: {} }, new Response('<html>', { status: 504 })];
    mockApi({ [FILE]: () => answers.shift() });
    show(<ExportButton what="events" query="days=7" />);
    await choose('JSON');
    await toast('Only owners can export.');
    await choose('JSON');
    await toast('The export failed. Try again.');
    await choose('JSON');
    await toast('The export failed. Try again.');
  });

  it('closes its menu, and is not there for members', async () => {
    mockApi({});
    const { unmount } = show(<ExportButton what="events" query="days=7" />);
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    unmount();
    show(<ExportButton what="events" query="days=7" />, member);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
