import { mockApi, record, renderPage, type ApiCall } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CopyField, day, RowMenu, strings, useRecords } from './common.tsx';
import { admin, M } from './fixtures.ts';

function Names({ module }: Readonly<{ module: string | null }>) {
  const { data, error, reload } = useRecords(module);
  return <><p>{error?.message ?? data?.map((r) => String(r.values.name)).join(',') ?? 'waiting'}</p><button type="button" onClick={reload}>Again</button></>;
}

describe('Loading every record', () => {
  it('asks for 100 at a time until it has them all', async () => {
    const api = mockApi({
      [`GET ${M('images')}`]: (call: ApiCall) => {
        const n = Number(call.query.get('page'));
        return { items: n < 3 ? [record({ name: `Image ${n}` }, { id: String(n) })] : [], total: 5, page: n, pageSize: 100 };
      },
    });
    renderPage(<Names module="images" />, admin);
    expect(await screen.findByText('Image 1,Image 2')).toBeInTheDocument();
    expect(api.calls.map((c) => [c.query.get('page'), c.query.get('pageSize')])).toEqual([['1', '100'], ['2', '100'], ['3', '100']]);
  });

  it('forgets an answer that comes after the page is closed', async () => {
    let answer = (_: unknown) => {};
    const api = mockApi({ [`GET ${M('images')}`]: () => new Promise((resolve) => { answer = resolve; }) });
    const { unmount } = renderPage(<Names module="images" />, admin);
    await vi.waitFor(() => expect(api.calls).toHaveLength(1));
    unmount();
    answer({ items: [], total: 0, page: 1, pageSize: 100 });
    await new Promise((done) => { setTimeout(done, 20); });
    expect(screen.queryByText('waiting')).not.toBeInTheDocument();
  });

  it('waits without a module, and recovers from an error', async () => {
    const api = mockApi({ [`GET ${M('images')}`]: { status: 500, body: { error: 'Broken' } } });
    const { unmount } = renderPage(<Names module={null} />, admin);
    expect(screen.getByText('waiting')).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
    unmount();
    renderPage(<Names module="images" />, admin);
    expect(await screen.findByText('Broken')).toBeInTheDocument();
    api.set(`GET ${M('images')}`, { items: [record({ name: 'Logo' })], total: 1, page: 1, pageSize: 100 });
    await userEvent.click(screen.getByRole('button', { name: 'Again' }));
    expect(await screen.findByText('Logo')).toBeInTheDocument();
  });
});

describe('Copying an address', () => {
  it('says when the browser does not allow it', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => { throw new Error('Not allowed'); }) } });
    renderPage(<CopyField label="Link" value="https://x" />, admin);
    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByText('Not allowed')).toBeInTheDocument();
  });
});

describe('Small pieces', () => {
  it('closes a row’s menu without doing anything', async () => {
    const onClick = vi.fn();
    renderPage(<RowMenu name="About" actions={[{ label: 'Delete', onClick, danger: true }]} />, admin);
    await userEvent.click(screen.getByRole('button', { name: 'About actions' }));
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(onClick).not.toHaveBeenCalled();
  });
  it('shows no day for a time it cannot read', () => {
    expect([day('some day'), day(null), day('2026-12-09T10:00:00Z')]).toEqual(['', '', '9 Dec 2026']);
  });
  it('reads only the texts of a list', () => {
    expect(strings(['a', 1, null, 'b'])).toEqual(['a', 'b']);
    expect(strings('a')).toEqual([]);
  });
});
