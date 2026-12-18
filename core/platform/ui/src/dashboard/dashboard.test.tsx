import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderPage } from '../testing.tsx';
import { DashboardGrid, keyChange, type DashboardWidget } from './DashboardGrid.tsx';
import {
  CELL_HEIGHT, GRID_COLUMNS, GRID_GAP, byPosition, cellsMoved, clampItem, collides, compact, defaultLayout, forColumns, isLayout,
  layoutRows, nudge, placeItem, resolveLayout, type LayoutItem,
} from './layout.ts';
import { downloadPng, fileSlug } from './png.ts';

const shots = vi.hoisted(() => ({ domToBlob: vi.fn() }));
vi.mock('modern-screenshot', () => ({ domToBlob: shots.domToBlob }));

const at = (id: string, x: number, y: number, w: number, h: number): LayoutItem => ({ id, x, y, w, h });

describe('dashboard layout', () => {
  it('clamps a place to the grid and the size limits', () => {
    expect(GRID_COLUMNS).toBe(12);
    expect(clampItem(at('a', -2, -1, 0.4, 20))).toEqual(at('a', 0, 0, 1, 12));
    expect(clampItem(at('a', 11, 2.6, 4, 1), { minW: 3, maxW: 4, minH: 2, maxH: 3 })).toEqual(at('a', 8, 3, 4, 2));
    expect(clampItem(at('a', 0, 0, 1, 1), { minW: 20 }, 6)).toEqual(at('a', 0, 0, 6, 1));
  });

  it('finds overlaps and reading order', () => {
    expect(collides(at('a', 0, 0, 2, 2), at('b', 1, 1, 2, 2))).toBe(true);
    expect(collides(at('a', 0, 0, 2, 2), at('a', 0, 0, 2, 2))).toBe(false);
    expect(collides(at('a', 0, 0, 2, 2), at('b', 2, 0, 2, 2))).toBe(false);
    expect([at('b', 3, 1, 1, 1), at('a', 5, 0, 1, 1), at('c', 0, 1, 1, 1)].sort(byPosition).map((i) => i.id)).toEqual(['a', 'c', 'b']);
  });

  it('pulls widgets up, resolves overlaps and keeps a pinned one in place', () => {
    expect(compact([at('a', 0, 5, 6, 2), at('b', 0, 5, 6, 2), at('c', 6, 9, 6, 1)])).toEqual([at('a', 0, 0, 6, 2), at('b', 0, 2, 6, 2), at('c', 6, 0, 6, 1)]);
    expect(compact([at('a', 0, 0, 6, 2), at('b', 0, 1, 6, 2)], 'b')).toEqual([at('a', 0, 3, 6, 2), at('b', 0, 1, 6, 2)]);
    expect(compact([at('a', 0, 4, 6, 2)], 'gone')).toEqual([at('a', 0, 0, 6, 2)]);
  });

  it('flows widgets into the default layout and keeps a saved one', () => {
    const slots = [{ id: 'a', w: 8, h: 2 }, { id: 'b', w: 6, h: 3 }, { id: 'c', w: 4, h: 1, minW: 6 }];
    expect(defaultLayout(slots)).toEqual([at('a', 0, 0, 8, 2), at('b', 0, 2, 6, 3), at('c', 6, 2, 6, 1)]);
    expect(resolveLayout(null, slots)).toEqual(defaultLayout(slots));
    expect(resolveLayout([], slots)).toEqual(defaultLayout(slots));
    expect(resolveLayout([at('b', 6, 0, 6, 3), at('gone', 0, 0, 6, 6), at('a', 0, 0, 2, 2)], slots)).toEqual([at('b', 6, 0, 6, 3), at('a', 0, 0, 2, 2), at('c', 0, 2, 6, 1)]);
  });

  it('moves, resizes and nudges widgets', () => {
    const base = [at('a', 0, 0, 6, 3), at('b', 6, 0, 6, 3), at('c', 0, 3, 6, 2)];
    expect(placeItem(base, at('c', 6, 0, 6, 2))).toEqual([at('a', 0, 0, 6, 3), at('b', 6, 2, 6, 3), at('c', 6, 0, 6, 2)]);
    expect(nudge(base, 'gone', { dx: 1 })).toEqual(base);
    const stack = [at('a', 0, 0, 6, 1), at('b', 0, 1, 6, 1), at('c', 0, 2, 6, 1)];
    expect(nudge(stack, 'c', { dy: -1 })).toEqual([at('a', 0, 1, 6, 1), at('b', 0, 2, 6, 1), at('c', 0, 0, 6, 1)]);
    expect(nudge(stack, 'a', { dy: 1 })).toEqual([at('a', 0, 2, 6, 1), at('b', 0, 0, 6, 1), at('c', 0, 1, 6, 1)]);
    expect(nudge(base, 'a', { dy: 1 })).toEqual([at('a', 0, 2, 6, 3), at('b', 6, 0, 6, 3), at('c', 0, 0, 6, 2)]);
    expect(nudge(base, 'c', { dy: -1 })).toEqual([at('a', 0, 2, 6, 3), at('b', 6, 0, 6, 3), at('c', 0, 0, 6, 2)]);
    expect(nudge(base, 'b', { dy: -1 })).toEqual(base);
    expect(nudge(base, 'b', { dy: 1 })).toEqual(base);
    expect(nudge(base, 'c', { dx: 1, dw: -1, dh: 1 }, { minW: 2 })).toEqual([at('a', 0, 0, 6, 3), at('b', 6, 0, 6, 3), at('c', 1, 3, 5, 3)]);
  });

  it('turns pixels into cells and halves or stacks the layout on narrow screens', () => {
    expect(cellsMoved(130, 180, 64)).toEqual({ dx: 2, dy: 2 });
    expect(cellsMoved(3, -CELL_HEIGHT - GRID_GAP, 0)).toEqual({ dx: 3, dy: -1 });
    const base = [at('b', 6, 0, 6, 3), at('a', 0, 0, 6, 3), at('c', 0, 3, 12, 1)];
    expect(forColumns(base, 12)).toEqual(base);
    expect(forColumns(base, 6)).toEqual([at('a', 0, 0, 3, 3), at('b', 3, 0, 3, 3), at('c', 0, 3, 6, 1)]);
    expect(forColumns(base, 1)).toEqual([at('a', 0, 0, 1, 3), at('b', 0, 3, 1, 3), at('c', 0, 6, 1, 1)]);
    expect(layoutRows(base)).toBe(4);
    expect(layoutRows([])).toBe(0);
  });

  it('recognises a saved layout', () => {
    expect(isLayout([at('a', 0, 0, 1, 1)])).toBe(true);
    expect(isLayout('x')).toBe(false);
    expect(isLayout([null])).toBe(false);
    expect(isLayout([{ id: 1, x: 0, y: 0, w: 1, h: 1 }])).toBe(false);
    expect(isLayout([{ id: 'a', x: 0, y: 0, w: Number.NaN, h: 1 }])).toBe(false);
  });

  it('reads arrow keys as moves and Shift+arrows as resizes', () => {
    expect(keyChange('ArrowLeft', false)).toEqual({ dx: -1, dy: 0 });
    expect(keyChange('ArrowDown', true)).toEqual({ dw: 0, dh: 1 });
    expect(keyChange('Enter', false)).toBeNull();
  });
});

describe('PNG downloads', () => {
  it('names files and saves an element as a PNG', async () => {
    expect(fileSlug('  Leads by Stage! ')).toBe('leads-by-stage');
    expect(fileSlug('***')).toBe('chart');
    const create = vi.fn(() => 'blob:png');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }));
    const blob = new Blob(['png']);
    shots.domToBlob.mockResolvedValueOnce(blob);
    const node = document.createElement('div');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await downloadPng(node, 'Sales board', '#fff');
    expect(shots.domToBlob).toHaveBeenCalledWith(node, { scale: 2, backgroundColor: '#fff', type: 'image/png' });
    expect(create).toHaveBeenCalledWith(blob);
    expect(click).toHaveBeenCalled();
  });
});

const widgets: DashboardWidget[] = [
  { id: 'leads', title: 'Leads', w: 6, h: 3, actions: <button type="button">This month</button>, render: () => <p>Leads body</p> },
  { id: 'revenue', title: 'Revenue', w: 6, h: 3, render: () => <p>Revenue body</p> },
  { id: 'notes', title: 'Notes', w: 6, h: 2, minW: 3, noExport: true, render: () => <p>Notes body</p> },
];
const PREF = '/api/o/acme/layouts/sales';
const NONE = { board: 'sales', layout: null, updatedAt: null };
const pointer = (target: Element | Window, type: string, x: number, y: number) => {
  if (target === window) act(() => { window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y })); });
  else fireEvent(target as Element, new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
};
/** The messages `notify` sends while a test runs. */
function captureToasts() {
  const messages: string[] = [];
  const listen = (event: Event) => messages.push((event as CustomEvent<{ message: string }>).detail.message);
  window.addEventListener('dashapp:notify', listen);
  return { messages, stop: () => window.removeEventListener('dashapp:notify', listen) };
}
const saved = (api: ReturnType<typeof mockApi>) => api.to(`PUT ${PREF}`).at(-1)!.body as { layout: LayoutItem[] };

describe('DashboardGrid', () => {
  beforeEach(() => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:png'), revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    shots.domToBlob.mockReset();
    shots.domToBlob.mockResolvedValue(new Blob(['png']));
  });

  it('arranges widgets with the keyboard and the Arrange menu, then saves the layout', async () => {
    const api = mockApi({ [`GET ${PREF}`]: NONE, [`PUT ${PREF}`]: (call: { body: unknown }) => ({ ...NONE, ...(call.body as object) }) });
    renderPage(<DashboardGrid dashboardId="sales" widgets={widgets} title={<h2>Sales</h2>} toolbar={<button type="button">Refresh</button>} />);
    expect(screen.getByRole('heading', { name: 'Sales' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'This month' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Notes options' })).not.toBeInTheDocument();
    const customise = screen.getByRole('button', { name: 'Customise' });
    await waitFor(() => expect(customise).toBeEnabled());
    await userEvent.click(customise);
    expect(screen.getByRole('status')).toHaveTextContent('Drag a widget by its handle');
    expect(screen.queryByRole('button', { name: 'This month' })).not.toBeInTheDocument();

    const leadsHandle = screen.getByRole('button', { name: 'Move Leads' });
    fireEvent.keyDown(leadsHandle, { key: 'Enter' });
    fireEvent.keyDown(leadsHandle, { key: 'ArrowDown' });

    await userEvent.click(screen.getByRole('button', { name: 'Notes options' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).queryByRole('menuitem', { name: 'Download PNG' })).not.toBeInTheDocument();
    for (const label of ['Move right', 'Move left']) await userEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: label }));
    await userEvent.keyboard('{Escape}');

    const toasts = captureToasts();
    await userEvent.click(screen.getByRole('button', { name: 'Save layout' }));
    await waitFor(() => expect(toasts.messages).toEqual(['Layout saved']));
    toasts.stop();
    expect(saved(api).layout).toEqual([at('leads', 0, 2, 6, 3), at('revenue', 6, 0, 6, 3), at('notes', 0, 0, 6, 2)]);
    expect(screen.getByRole('button', { name: 'Customise' })).toBeInTheDocument();
  });

  it('drags a widget by its handle and resizes it from the corner', async () => {
    const api = mockApi({ [`GET ${PREF}`]: { ...NONE, layout: [at('leads', 0, 0, 6, 3), at('revenue', 6, 0, 6, 3), at('notes', 0, 3, 6, 2)] }, [`PUT ${PREF}`]: NONE });
    renderPage(<DashboardGrid dashboardId="sales" widgets={widgets} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Customise' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Customise' }));

    // The grid has no width here, so only its gap is left for the columns.
    const column = GRID_GAP / GRID_COLUMNS;
    pointer(screen.getByRole('button', { name: 'Move Notes' }), 'pointerdown', 0, 0);
    pointer(window, 'pointermove', 6 * column, -3 * (CELL_HEIGHT + GRID_GAP));
    pointer(window, 'pointerup', 6, 0);
    pointer(window, 'pointermove', 50, 50);

    const leads = screen.getByRole('region', { name: 'Leads' });
    pointer(leads.querySelector('[role="presentation"]')!, 'pointerdown', 0, 0);
    pointer(window, 'pointermove', -column, CELL_HEIGHT + GRID_GAP);
    pointer(window, 'pointerup', 0, 0);

    await userEvent.click(screen.getByRole('button', { name: 'Save layout' }));
    await waitFor(() => expect(api.to(`PUT ${PREF}`)).toHaveLength(1));
    expect(saved(api).layout).toEqual([at('leads', 0, 0, 5, 4), at('revenue', 6, 2, 6, 3), at('notes', 6, 0, 6, 2)]);
  });

  it('cancels, resets, and reports a failed save, reset or image', async () => {
    const api = mockApi({ [`GET ${PREF}`]: NONE, [`PUT ${PREF}`]: { status: 500, body: { error: 'Store down' } }, [`DELETE ${PREF}`]: { status: 204 } });
    renderPage(<DashboardGrid dashboardId="sales" widgets={widgets} exportName="Sales board" />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Customise' })).toBeEnabled());

    await userEvent.click(screen.getByRole('button', { name: 'Download dashboard as PNG' }));
    await waitFor(() => expect(shots.domToBlob).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole('button', { name: 'Leads options' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Download PNG' }));
    await waitFor(() => expect(shots.domToBlob).toHaveBeenCalledTimes(2));
    expect(shots.domToBlob.mock.calls[1]![0]).toBe(screen.getByRole('region', { name: 'Leads' }));
    shots.domToBlob.mockRejectedValueOnce(new Error('Canvas tainted'));
    const toasts = captureToasts();
    await userEvent.click(screen.getByRole('button', { name: 'Download dashboard as PNG' }));
    await waitFor(() => expect(toasts.messages).toContain('Could not make the image: Canvas tainted'));

    await userEvent.click(screen.getByRole('button', { name: 'Customise' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Customise' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Customise' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save layout' }));
    await waitFor(() => expect(toasts.messages.at(-1)).toMatch(/^Could not save the layout/));
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(toasts.messages.at(-1)).toBe('Layout reset to the default'));
    expect(api.to(`DELETE ${PREF}`)).toHaveLength(1);

    api.set(`DELETE ${PREF}`, { status: 500, body: { error: 'Store down' } });
    await userEvent.click(screen.getByRole('button', { name: 'Customise' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(toasts.messages.at(-1)).toMatch(/^Could not reset the layout/));
    toasts.stop();
  });

  it('shows six columns on tablets and one on phones, without Customise', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({ matches: /max-width:\s*899/.test(query), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }) as unknown as MediaQueryList);
    mockApi({ [`GET ${PREF}`]: NONE });
    const view = renderPage(<DashboardGrid dashboardId="sales" widgets={widgets} />);
    expect(view.container.querySelector('[data-columns]')).toHaveAttribute('data-columns', '6');
    expect(screen.queryByRole('button', { name: 'Customise' })).not.toBeInTheDocument();
    view.unmount();
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({ matches: /max-width/.test(query), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }) as unknown as MediaQueryList);
    const phone = renderPage(<DashboardGrid dashboardId="sales" widgets={widgets} />);
    expect(phone.container.querySelector('[data-columns]')).toHaveAttribute('data-columns', '1');
  });
});
