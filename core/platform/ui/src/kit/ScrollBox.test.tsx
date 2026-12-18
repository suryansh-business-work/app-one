import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScrollBox } from './ScrollBox.tsx';

/** jsdom has no layout: give every box this much content in this much room. */
function layout(size: { scrollWidth?: number; scrollHeight?: number }) {
  for (const [key, value] of Object.entries({ clientWidth: 100, clientHeight: 100, scrollWidth: 100, scrollHeight: 100, ...size })) {
    vi.spyOn(HTMLElement.prototype, key as 'clientWidth', 'get').mockReturnValue(value);
  }
}

let resized: () => void = () => {};
const observe = () => vi.stubGlobal('ResizeObserver', class {
  constructor(callback: () => void) { resized = callback; }
  observe() {}
  disconnect() {}
});

afterEach(() => vi.unstubAllGlobals());

describe('ScrollBox', () => {
  it('is a named tab stop only while there is something to scroll', () => {
    observe();
    layout({ scrollWidth: 300 });
    render(<ScrollBox label="Prices" sx={{ p: 1 }}><p>Wide</p></ScrollBox>);
    const box = screen.getByRole('group', { name: 'Prices' });
    expect(box).toHaveAttribute('tabindex', '0');
    layout({});
    act(() => resized());
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.getByText('Wide').parentElement).not.toHaveAttribute('tabindex');
    layout({ scrollHeight: 300 });
    act(() => resized());
    expect(screen.getByRole('group', { name: 'Prices' })).toBeInTheDocument();
  });

  it('leaves the tab stops to its content when there are some', () => {
    layout({ scrollWidth: 300 });
    render(<ScrollBox label="Prices" sx={[{ p: 1 }]}><a href="/prices">Prices</a></ScrollBox>);
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });
});
