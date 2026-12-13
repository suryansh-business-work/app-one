import { renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { list, num, str } from './api.ts';
import { EmbeddedModule, message, Problem, Status } from './common.tsx';
import { custom } from './custom.tsx';
import { options } from './fixtures.ts';

describe('Shared pieces', () => {
  it('names known states, shows unknown ones as they are, and a dash for nothing', () => {
    renderPage(<><Status value="pending" /><Status value="paused" /><Status value="" /><Status value={3} /></>, options());
    expect(screen.getByText('Waiting')).toBeInTheDocument();
    expect(screen.getByText('paused')).toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('offers to try a failed load again', async () => {
    const retry = vi.fn();
    renderPage(<Problem error={new Error('Server down')} retry={retry} />, options());
    expect(screen.getByText('Server down')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('shows nothing for a module the portal does not have', () => {
    const { container } = renderPage(<EmbeddedModule module="nope" />, options());
    expect(container).toBeEmptyDOMElement();
  });

  it('turns anything thrown into a sentence', () => {
    expect(message(new Error('Boom'))).toBe('Boom');
    expect(message('boom')).toBe('Something went wrong. Try again.');
  });

  it('reads loose values', () => {
    expect(str(1)).toBe('');
    expect(num(Number.NaN)).toBeNull();
    expect(list('a, b\nc,')).toEqual(['a', 'b', 'c']);
    expect(list(['a', 1])).toEqual(['a']);
    expect(list(null)).toEqual([]);
  });

  it('has a page for every custom section', () => {
    expect(Object.keys(custom)).toContain('secrets');
    expect(Object.values(custom).every((page) => typeof page === 'function')).toBe(true);
  });
});
