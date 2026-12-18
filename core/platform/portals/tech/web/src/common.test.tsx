import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { list, num, str } from './api.ts';
import { EmbeddedModule, Loaded, message, Problem, Status } from './common.tsx';
import { custom } from './custom.tsx';
import { options } from './fixtures.ts';

describe('Shared pieces', () => {
  it('names known states, shows unknown ones as they are, and a dash for nothing', () => {
    renderPage(<><Status value="pending" /><Status value="parked" /><Status value="" /><Status value={3} /></>, options());
    expect(screen.getByText('Waiting')).toBeInTheDocument();
    expect(screen.getByText('parked')).toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('offers to try a failed load again', async () => {
    const retry = vi.fn();
    renderPage(<Problem error={new Error('Server down')} retry={retry} />, options());
    expect(screen.getByText('Server down')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('loads again when somebody changes what it shows, and after a failure', async () => {
    const heard = new Map<string, (e: MessageEvent) => void>();
    class Source {
      readyState = 1;
      onopen = null;
      onerror = null;
      addEventListener(name: string, listener: (e: MessageEvent) => void) { heard.set(name, listener); }
      removeEventListener() { /* nothing to undo */ }
      close() { /* nothing to close */ }
    }
    vi.stubGlobal('EventSource', Source);
    const api = mockApi({ 'GET /api/thing': { status: 500, body: { error: 'Not now' } } });
    renderPage(<><Loaded<{ name: string }> path="/api/thing" live={['monitors']}>{(d) => d.name}</Loaded><Loaded path="/api/other">{() => null}</Loaded></>, options());
    expect(await screen.findByText('Not now')).toBeInTheDocument();
    const say = (module: string) => act(() => heard.get('record')!(new MessageEvent('record', { data: JSON.stringify({ module }) })));
    api.set('GET /api/thing', { name: 'Fresh' });
    say('domains');
    expect(api.to('GET /api/thing')).toHaveLength(1);
    say('monitors');
    expect(await screen.findByText('Fresh')).toBeInTheDocument();
    await waitFor(() => expect(api.to('GET /api/thing')).toHaveLength(2));
    vi.unstubAllGlobals();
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
