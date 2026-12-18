import { renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Drawing, Edge } from './api.ts';
import { Canvas, type Mark } from './Canvas.tsx';
import { catalog, drawing, step } from './fixtures.ts';

const surface = () => screen.getByRole('group', { name: 'Drawing' });
const world = () => surface().firstElementChild as HTMLElement;
const card = (name: string) => screen.getByRole('button', { name }).parentElement!;

function show({ d = drawing(), edge = null, marks, selected = null, locked }: { d?: Drawing; edge?: Edge | null; marks?: Record<string, Mark>; selected?: string | null; locked?: boolean } = {}) {
  const edit = { onEdge: vi.fn(), onMove: vi.fn(), onConnect: vi.fn(), onCut: vi.fn() };
  const onSelect = vi.fn();
  const view = renderPage(<Canvas drawing={d} catalog={catalog} selected={selected} onSelect={onSelect} marks={marks} edit={locked ? undefined : { ...edit, edge }} />);
  return { ...edit, onSelect, view };
}

describe('looking at a drawing', () => {
  it('shows every step with its exits, lines and marks', () => {
    const { view, onSelect } = show({
      locked: true, selected: 'ask', marks: { mail: { tone: 'bad', note: 'Failed' } },
      d: drawing({ nodes: [...drawing().nodes, step('old', 'gone', { x: 60, y: 300 })], edges: [...drawing().edges, { from: 'ask', exit: 'maybe', to: 'mail' }, { from: 'ask', exit: 'no', to: 'lost' }, { from: 'lost', exit: 'next', to: 'mail' }] }),
    });
    expect(screen.getByRole('button', { name: 'Tell sales, Failed' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Is it urgent?' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Yes')).toBeInTheDocument();
    // A line of an exit that is gone stays; lines of steps that are gone do not.
    expect(view.container.querySelectorAll('[data-edge]')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /^Connect/ })).not.toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Start' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(onSelect).toHaveBeenCalledWith('start');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Start' }), { key: 'ArrowLeft' });
    fireEvent.click(view.container.querySelector('[data-edge]')!);
    fireEvent.click(surface());
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('is moved by dragging the background, which is no press', () => {
    const { onSelect } = show({ locked: true });
    const before = world().style.transform || getComputedStyle(world()).transform;
    fireEvent.pointerDown(surface(), { clientX: 0, clientY: 0 });
    fireEvent.pointerMove(surface(), { clientX: 40, clientY: 10 });
    fireEvent.pointerUp(surface());
    fireEvent.click(surface());
    expect(getComputedStyle(world()).transform).not.toBe(before);
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(world());
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('zooms with the buttons and Ctrl + wheel, and leaves the plain wheel to the page', () => {
    show({ locked: true });
    const size = () => screen.getByText(/^\d+%$/).textContent;
    expect(size()).toBe('30%');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(size()).toBe('36%');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.wheel(surface(), { deltaY: -1, ctrlKey: true });
    expect(size()).toBe('33%');
    fireEvent.wheel(surface(), { deltaY: 1, metaKey: true });
    expect(size()).toBe('30%');
    expect(fireEvent.wheel(surface(), { deltaY: 5 })).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show everything' }));
    expect(size()).toBe('30%');
  });
});

describe('drawing', () => {
  it('moves a step by dragging or with the arrow keys', () => {
    const { onMove } = show();
    const mail = screen.getByRole('button', { name: 'Tell sales' });
    fireEvent.pointerDown(mail, { clientX: 0, clientY: 0 });
    fireEvent.pointerUp(surface());
    expect(onMove).not.toHaveBeenCalled();
    fireEvent.pointerMove(surface(), { clientX: 5, clientY: 5 });
    fireEvent.pointerDown(mail, { clientX: 0, clientY: 0 });
    fireEvent.pointerMove(surface(), { clientX: 30, clientY: 15 });
    expect(getComputedStyle(card('Tell sales')).left).toBe('700px');
    fireEvent.pointerUp(surface());
    expect(onMove).toHaveBeenCalledWith('mail', 700, 130);
    fireEvent.keyDown(mail, { key: 'ArrowDown' });
    expect(onMove).toHaveBeenLastCalledWith('mail', 600, 90);
    fireEvent.keyDown(mail, { key: 'a' });
    expect(onMove).toHaveBeenCalledTimes(2);
  });

  it('scrolls with the plain wheel', () => {
    show();
    expect(fireEvent.wheel(surface(), { deltaX: 5, deltaY: 5 })).toBe(false);
  });

  it('connects by dragging from an exit to a step', () => {
    const { onConnect, view } = show();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Connect "No" of Is it urgent?' }));
    fireEvent.pointerMove(surface(), { clientX: 10, clientY: 10 });
    expect(view.container.querySelector('path[stroke-dasharray]')).toBeInTheDocument();
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Tell sales' }));
    expect(onConnect).toHaveBeenCalledWith({ from: 'ask', exit: 'no', to: 'mail' });
  });

  it('connects by pressing an exit and then a step, until Escape or the background', () => {
    const { onConnect, onSelect, onEdge } = show();
    const exit = screen.getByRole('button', { name: 'Connect "No" of Is it urgent?' });
    const hint = 'Press the step it leads to. Escape cancels.';
    fireEvent.click(exit);
    expect(screen.getByText(hint)).toBeInTheDocument();
    fireEvent.keyDown(surface(), { key: 'a' });
    fireEvent.keyDown(surface(), { key: 'Escape' });
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
    fireEvent.click(exit);
    fireEvent.click(surface());
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
    expect(onEdge).toHaveBeenCalledWith(null);
    fireEvent.click(exit);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Tell sales' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tell sales' }));
    expect(onConnect).toHaveBeenCalledWith({ from: 'ask', exit: 'no', to: 'mail' });
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('picks a line and removes it', () => {
    const d = drawing();
    const { onEdge, onCut, view } = show({ d, edge: d.edges[1] });
    fireEvent.click(view.container.querySelector('[data-edge="start.next>ask"]')!);
    expect(onEdge).toHaveBeenCalledWith(d.edges[0]);
    const remove = screen.getByRole('button', { name: 'Remove the connection' });
    fireEvent.pointerDown(remove);
    fireEvent.click(remove);
    expect(onCut).toHaveBeenCalledWith(d.edges[1]);
  });
});
