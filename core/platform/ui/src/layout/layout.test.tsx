import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ColorModeProvider } from '../colorMode.tsx';
import { ActionButton, DetailHero, DetailPage, StatTile, initials } from './DetailPage.tsx';
import { FRAME, FloatingWindow, clampRect, initialRect, useFloatingFrame } from './FloatingWindow.tsx';
import { DetailDrawer, PanelBoundary, PanelSection, ShiftingDrawer } from './SideDrawer.tsx';
import { UrlTabs, useTabParam, type TabItem } from './UrlTabs.tsx';

function Where() {
  const location = useLocation();
  return <output aria-label="where">{location.pathname + location.search}</output>;
}

function inRouter(ui: ReactNode, entries: (string | { pathname: string; state?: unknown })[] = ['/page'], index = entries.length - 1) {
  return render(
    <ColorModeProvider initial="light">
      <MemoryRouter initialEntries={entries} initialIndex={index}>
        <Routes><Route path="*" element={<>{ui}<Where /></>} /></Routes>
      </MemoryRouter>
    </ColorModeProvider>,
  );
}

const items: TabItem[] = [
  { value: 'overview', label: 'Overview', content: <p>Overview body</p> },
  { value: 'contacts', label: 'Contacts', count: 3, content: <p>Contacts body</p> },
  { value: 'files', label: 'Files', count: null, icon: <span>i</span>, content: <p>Files body</p> },
  { value: 'locked', label: 'Locked', disabled: true, content: <p>Locked body</p> },
];

describe('UrlTabs', () => {
  it('opens the first tab, keeps the choice in the URL and shows counts', async () => {
    inRouter(<UrlTabs items={items} label="Lead sections" />, ['/page?q=1']);
    expect(screen.getByRole('tablist', { name: 'Lead sections' })).toBeInTheDocument();
    expect(screen.getByText('Overview body')).toBeInTheDocument();
    expect(screen.getByLabelText('3 items')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: /Contacts/ }));
    expect(screen.getByText('Contacts body')).toBeInTheDocument();
    expect(screen.queryByText('Overview body')).not.toBeInTheDocument();
    expect(screen.getByLabelText('where')).toHaveTextContent('/page?q=1&selectedtab=contacts');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', expect.stringContaining('-tab-contacts'));
  });

  it('reads the tab from the URL, ignores a disabled or unknown one and uses the fallback', () => {
    const view = inRouter(<UrlTabs items={items} label="Sections" fallback="files" />, ['/page?selectedtab=locked']);
    expect(screen.getByText('Files body')).toBeInTheDocument();
    view.unmount();
    inRouter(<UrlTabs items={items} label="Sections" param="tab_b">{(value) => <p>Rendered {value}</p>}</UrlTabs>, ['/page?tab_b=contacts']);
    expect(screen.getByText('Rendered contacts')).toBeInTheDocument();
  });

  it('shows no panel when every tab is disabled', () => {
    inRouter(<UrlTabs items={[{ value: 'a', label: 'A', disabled: true }]} label="Sections" />);
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument();
  });

  it('builds links to a tab', () => {
    function Links() {
      const tabs = useTabParam(items, 'overview');
      return <a href={tabs.hrefOf('files')}>{tabs.value}</a>;
    }
    inRouter(<Links />, ['/page?x=2']);
    expect(screen.getByRole('link', { name: 'overview' })).toHaveAttribute('href', '?x=2&selectedtab=files');
  });
});

describe('DetailPage parts', () => {
  it('makes initials', () => {
    expect(initials('Asha  Rao')).toBe('AR');
    expect(initials('asha')).toBe('A');
    expect(initials('  ')).toBe('?');
  });

  it('shows a stat tile with a dash for no value and a hint', () => {
    inRouter(<><StatTile label="Followers" value={null} icon={<span>*</span>} hint="last week" /><StatTile label="Deals" value={4} /></>);
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByText('last week')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('shows the hero with every part, and a bare one', () => {
    const view = inRouter(
      <DetailHero
        title="Asha Rao"
        subtitle="Creator lead"
        avatar="/a.png"
        chips={<span>Hot</span>}
        tags={['yoga', 'pune']}
        actions={<button type="button">Call</button>}
        aside={<span>Score</span>}
        stats={<span>Stats here</span>}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Asha Rao' })).toBeInTheDocument();
    expect(screen.getByText('#yoga #pune')).toBeInTheDocument();
    expect(screen.getByText('Creator lead')).toBeInTheDocument();
    expect(screen.getByText('Hot')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Call' })).toBeInTheDocument();
    expect(screen.getByText('Score')).toBeInTheDocument();
    expect(screen.getByText('Stats here')).toBeInTheDocument();
    view.unmount();
    inRouter(<><DetailHero title="Bare" tags={[]} /><DetailHero title="Aside only" aside={<span>Ring</span>} /></>);
    expect(screen.getByText('B')).toBeInTheDocument();
    expect(screen.getByText('Ring')).toBeInTheDocument();
  });

  it('shows actions as links, buttons and disabled buttons with a reason', async () => {
    const onClick = vi.fn();
    inRouter(
      <>
        <ActionButton label="WhatsApp" href="https://wa.me/1" />
        <ActionButton label="Edit" variant="contained" onClick={onClick} />
        <ActionButton label="Call" href="tel:1" disabledReason="Add a phone number to call" />
      </>,
    );
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('target', '_blank');
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onClick).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Call' })).toBeDisabled();
    expect(screen.getByLabelText('Call: Add a phone number to call')).toBeInTheDocument();
  });
});

describe('DetailPage', () => {
  it('goes back to where the list was, to backTo, or to the previous page', async () => {
    const view = inRouter(<DetailPage hero={<p>Hero</p>} backTo="/list" />, ['/start', { pathname: '/page', state: { from: '/list?page=2' } }]);
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('where')).toHaveTextContent('/list?page=2');
    view.unmount();

    const second = inRouter(<DetailPage hero={<p>Hero</p>} backTo="/list" backLabel="All leads" />, ['/start', '/page']);
    await userEvent.click(screen.getByRole('button', { name: 'All leads' }));
    expect(screen.getByLabelText('where')).toHaveTextContent('/list');
    second.unmount();

    inRouter(<DetailPage hero={<p>Hero</p>} />, ['/start', '/page']);
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('where')).toHaveTextContent('/start');
  });

  it('shows loading, an error with retry, then the page with tabs and a side panel', async () => {
    const view = inRouter(<DetailPage hero={<p>Hero</p>} loading />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText('Hero')).not.toBeInTheDocument();
    view.unmount();

    const retry = vi.fn();
    const failed = inRouter(<DetailPage hero={<p>Hero</p>} error={new Error('Lead not found')} onRetry={retry} />);
    expect(screen.getByText(/Lead not found/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(retry).toHaveBeenCalled();
    failed.unmount();

    inRouter(
      <DetailPage hero={<p>Hero</p>} tabs={items} tabsLabel="Lead sections" defaultTab="contacts" side={<p>Next steps</p>} renderTab={(value) => <p>Tab {value}</p>}>
        <p>Extra</p>
      </DetailPage>,
    );
    expect(screen.getByText('Hero')).toBeInTheDocument();
    expect(screen.getByText('Tab contacts')).toBeInTheDocument();
    expect(within(screen.getByRole('complementary', { name: 'Details' })).getByText('Next steps')).toBeInTheDocument();
    expect(screen.getByText('Extra')).toBeInTheDocument();
  });

  it('renders without tabs', () => {
    inRouter(<DetailPage hero={<p>Hero</p>} tabs={[]} />);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });
});

function Boom({ fail }: Readonly<{ fail: boolean }>): ReactNode {
  if (fail) throw new Error('Kaboom');
  return <p>Fine</p>;
}

describe('PanelBoundary', () => {
  it('catches a render error and tries again', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onReset = vi.fn();
    function Harness() {
      const [fail, setFail] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setFail(false)}>Fix</button>
          <PanelBoundary onReset={onReset}><Boom fail={fail} /></PanelBoundary>
        </>
      );
    }
    render(<Harness />);
    expect(screen.getByText(/This panel could not be shown: Kaboom/)).toBeInTheDocument();
    expect(error).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Fix' }));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Fine')).toBeInTheDocument();
    expect(onReset).toHaveBeenCalled();
  });

  it('tries again without a reset handler', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<PanelBoundary><Boom fail /></PanelBoundary>);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText(/Kaboom/)).toBeInTheDocument();
  });
});

describe('ShiftingDrawer', () => {
  function Harness({ initial = false }: Readonly<{ initial?: boolean }>) {
    const [open, setOpen] = useState(initial);
    const [opener, setOpener] = useState(true);
    return (
      <ColorModeProvider initial="light">
        <ShiftingDrawer open={open} onClose={() => setOpen(false)} title="Ask AI" subtitle="About this lead" actions={<button type="button">New conversation</button>} panel={<p>Chat</p>}>
          {opener && <button type="button" onClick={() => setOpen(true)}>Open AI</button>}
          <button type="button" onClick={() => { setOpener(false); setOpen(false); }}>Close and remove</button>
        </ShiftingDrawer>
      </ColorModeProvider>
    );
  }

  it('opens beside the page on wide screens, takes focus, closes on Escape and gives focus back', async () => {
    render(<Harness />);
    const openButton = screen.getByRole('button', { name: 'Open AI' });
    await userEvent.click(openButton);
    const panel = screen.getByRole('complementary', { name: 'Ask AI' });
    await waitFor(() => expect(panel).toHaveFocus());
    expect(screen.getByText('About this lead')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New conversation' })).toBeInTheDocument();
    fireEvent.keyDown(panel, { key: 'Enter' });
    expect(screen.getByText('Chat')).toBeVisible();
    fireEvent.keyDown(panel, { key: 'Escape' });
    await waitFor(() => expect(openButton).toHaveFocus());
  });

  it('closes with Close and copes with the opener being gone', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Open AI' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close and remove' }));
    expect(screen.queryByRole('button', { name: 'Open AI' })).not.toBeInTheDocument();
    render(<Harness initial />);
    await userEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]!);
  });

  it('covers the page on phones', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }) as unknown as MediaQueryList);
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Open AI' }));
    expect(await screen.findByText('Chat')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByText('Chat')).not.toBeInTheDocument());
  });
});

describe('DetailDrawer and PanelSection', () => {
  it('shows a titled drawer with a footer at each width', async () => {
    const onClose = vi.fn();
    const view = render(
      <DetailDrawer open onClose={onClose} title="Candidate" subtitle="From research" actions={<button type="button">Open</button>} footer={<button type="button">Add to CRM</button>}>
        <PanelSection title="Evidence" action={<button type="button">Verify</button>}><p>Links</p></PanelSection>
      </DetailDrawer>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Candidate' });
    expect(within(dialog).getByRole('heading', { level: 3, name: 'Evidence' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add to CRM' })).toBeInTheDocument();
    expect(within(dialog).getByText('From research')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
    view.unmount();
    const md = render(<DetailDrawer open onClose={onClose} title="Wide" width="md"><PanelSection title="Plain"><p>Body</p></PanelSection></DetailDrawer>);
    expect(screen.getByRole('dialog', { name: 'Wide' })).toBeInTheDocument();
    md.unmount();
    render(<DetailDrawer open onClose={onClose} title="Exact" width={700}><p>Body</p></DetailDrawer>);
    expect(screen.getByRole('dialog', { name: 'Exact' })).toBeInTheDocument();
  });

  it('can be scrolled with the arrow keys when it is long and holds nothing to tab to', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900);
    render(<DetailDrawer open onClose={() => {}} title="Long"><p>Body</p></DetailDrawer>);
    expect(screen.getByRole('group', { name: 'Long' })).toHaveAttribute('tabindex', '0');
  });
});

describe('floating window geometry', () => {
  it('keeps a window on screen and at least its minimum size', () => {
    expect(clampRect({ x: -50, y: -50, w: 100, h: 100 }, 1200, 800)).toEqual({ x: FRAME.gutter, y: FRAME.gutter, w: FRAME.minW, h: FRAME.minH });
    expect(clampRect({ x: 2000, y: 2000, w: 5000, h: 5000 }, 1200, 800)).toEqual({ x: 16, y: 16, w: 1168, h: 768 });
    expect(clampRect({ x: 0, y: 0, w: 400, h: 400 }, 20, 20)).toEqual({ x: 16, y: 16, w: 0, h: 0 });
  });

  it('starts at the bottom right', () => {
    expect(initialRect(1200, 800, 440, 560)).toEqual({ x: 744, y: 224, w: 440, h: 560 });
    expect(initialRect(360, 640, 440, 560)).toEqual({ x: 16, y: 64, w: 328, h: 560 });
  });
});

const key = (k: string, shiftKey = false) => ({ key: k, shiftKey, preventDefault: vi.fn() }) as unknown as KeyboardEvent;
const pointer = (x: number, y: number, target: Element = document.body) => ({ clientX: x, clientY: y, target, preventDefault: vi.fn() }) as unknown as PointerEvent;
const movePointer = (x: number, y: number) => act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y })); });

describe('useFloatingFrame', () => {
  it('moves and resizes with keys, and not while maximised', () => {
    const { result } = renderHook(() => useFloatingFrame());
    const start = result.current.rect;
    expect(start).toEqual(initialRect(window.innerWidth, window.innerHeight, 440, 560));
    act(() => result.current.onMoveKey(key('ArrowLeft')));
    expect(result.current.rect.x).toBe(start.x - FRAME.step);
    act(() => result.current.onMoveKey(key('ArrowUp', true)));
    expect(result.current.rect.h).toBe(start.h - FRAME.step);
    const before = result.current.rect;
    act(() => result.current.onMoveKey(key('a')));
    expect(result.current.rect).toEqual(before);
    act(() => result.current.toggleMinimize());
    act(() => result.current.onMoveKey(key('ArrowUp', true)));
    expect(result.current.rect).toEqual({ ...before, y: before.y - FRAME.step });
    act(() => result.current.toggleMinimize());
    act(() => result.current.toggleMaximize());
    act(() => result.current.onMoveKey(key('ArrowLeft')));
    expect(result.current.rect).toEqual({ ...before, y: before.y - FRAME.step });
    // Minimising a maximised window restores it to maximised.
    act(() => result.current.toggleMinimize());
    expect(result.current.mode).toBe('minimized');
    act(() => result.current.toggleMinimize());
    expect(result.current.mode).toBe('maximized');
  });

  it('drags by the title bar and resizes from the corner, but not from a button or while maximised', () => {
    const { result } = renderHook(() => useFloatingFrame({ w: 400, h: 400 }));
    const start = result.current.rect;
    movePointer(0, 0);
    expect(result.current.rect).toEqual(start);
    act(() => result.current.onTitlePointerDown(pointer(500, 300)));
    movePointer(480, 290);
    expect(result.current.rect).toEqual({ ...start, x: start.x - 20, y: start.y - 10 });
    act(() => { window.dispatchEvent(new MouseEvent('pointerup')); });
    movePointer(0, 0);
    expect(result.current.rect).toEqual({ ...start, x: start.x - 20, y: start.y - 10 });

    const moved = result.current.rect;
    act(() => result.current.onResizePointerDown(pointer(100, 100)));
    movePointer(60, 80);
    expect(result.current.rect).toEqual({ ...moved, w: moved.w - 40, h: moved.h - 20 });
    act(() => { window.dispatchEvent(new MouseEvent('pointerup')); });

    const button = document.createElement('button');
    document.body.append(button);
    const handle = document.createElement('button');
    handle.dataset.moveHandle = '';
    document.body.append(handle);
    const resized = result.current.rect;
    act(() => result.current.onTitlePointerDown(pointer(0, 0, button)));
    movePointer(50, 50);
    expect(result.current.rect).toEqual(resized);
    act(() => result.current.onTitlePointerDown(pointer(0, 0, handle)));
    movePointer(-10, 0);
    expect(result.current.rect.x).toBe(resized.x - 10);
    act(() => { window.dispatchEvent(new MouseEvent('pointerup')); });
    button.remove();
    handle.remove();

    act(() => result.current.toggleMaximize());
    const maxed = result.current.rect;
    act(() => result.current.onResizePointerDown(pointer(0, 0)));
    movePointer(50, 50);
    expect(result.current.rect).toEqual(maxed);
  });

  it('stays on screen when the browser window shrinks', () => {
    const { result } = renderHook(() => useFloatingFrame());
    const width = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 500, configurable: true });
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(result.current.rect.x + result.current.rect.w).toBeLessThanOrEqual(500 - FRAME.gutter);
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  });
});

describe('FloatingWindow', () => {
  it('minimises, maximises, restores and closes, keeping its content', async () => {
    const onClose = vi.fn();
    render(
      <ColorModeProvider initial="light">
        <FloatingWindow title="New email" icon={<span>@</span>} onClose={onClose} minimized={<span>Draft saved</span>} titleActions={<button type="button">Pop out</button>}>
          <input aria-label="Subject" />
        </FloatingWindow>
      </ColorModeProvider>,
    );
    const dialog = screen.getByRole('dialog', { name: 'New email' });
    expect(dialog).toHaveAttribute('data-mode', 'normal');
    expect(dialog).toHaveAttribute('aria-modal', 'false');
    await userEvent.type(screen.getByLabelText('Subject'), 'Hello');
    await userEvent.click(screen.getByRole('button', { name: 'Minimise' }));
    expect(dialog).toHaveAttribute('data-mode', 'minimized');
    expect(screen.getByText('Draft saved')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Maximise' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(screen.getByLabelText('Subject')).toHaveValue('Hello');
    await userEvent.click(screen.getByRole('button', { name: 'Maximise' }));
    expect(dialog).toHaveAttribute('data-mode', 'maximized');
    expect(screen.queryByRole('button', { name: 'Move window' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restore size' }));
    expect(dialog).toHaveAttribute('data-mode', 'normal');
    fireEvent.doubleClick(screen.getByRole('heading', { name: 'New email' }));
    expect(dialog).toHaveAttribute('data-mode', 'maximized');
    fireEvent.doubleClick(screen.getByRole('heading', { name: 'New email' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move window' }), { key: 'ArrowRight' });
    fireEvent(screen.getByRole('heading', { name: 'New email' }), new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }));
    fireEvent(dialog.querySelector('[aria-hidden="true"]')!, new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }));
    expect(screen.getByRole('button', { name: 'Pop out' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows only the title when minimised without a summary', async () => {
    render(<ColorModeProvider initial="light"><FloatingWindow title="Call" onClose={() => {}} width={320} height={300}><p>Dialer</p></FloatingWindow></ColorModeProvider>);
    await userEvent.click(screen.getByRole('button', { name: 'Minimise' }));
    expect(screen.getByText('Dialer')).not.toBeVisible();
  });
});
