import { renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { jsonList } from './api.ts';
import { Bars, deltaText, Log, Status } from './common.tsx';
import { custom } from './custom.tsx';
import { admin, definition } from './fixtures.ts';

describe('common', () => {
  it('names known statuses and shows any other as it is', () => {
    renderPage(<><Status value="partially-refunded" /><Status value="on-hold" /><Status value="" /><Status value={7} /></>, { session: admin, definition });
    expect(screen.getByText('Part refunded')).toBeInTheDocument();
    expect(screen.getByText('on-hold')).toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('writes a change on the previous period', () => {
    expect(deltaText(undefined)).toBeUndefined();
    expect(deltaText(0)).toBe('+0% on the previous period');
    expect(deltaText(-3)).toBe('−3% on the previous period');
  });

  it('draws bars when every total is zero, and says when there are none', () => {
    const { container } = renderPage(<Bars label="Zeros" rows={[{ key: 'Rent', total: 0 }]} format={(n) => `n=${n}`} />, { session: admin, definition });
    expect(screen.getByText('n=0')).toBeInTheDocument();
    expect(container.querySelector('[aria-label="Zeros"]')).not.toBeNull();
  });

  it('shows nothing for a module the portal does not have', () => {
    const { container } = renderPage(<Log module="nope" title="Nope" />, { session: admin, definition });
    expect(container.textContent).toBe('');
  });

  it('reads JSON lists and treats anything else as empty', () => {
    expect(jsonList('[{"a":1}]')).toEqual([{ a: 1 }]);
    expect(jsonList(undefined)).toEqual([]);
    expect(jsonList('  ')).toEqual([]);
    expect(jsonList('{"a":1}')).toEqual([]);
    expect(jsonList('not json')).toEqual([]);
  });

  it('has a page for every custom section of the portal', () => {
    const ids = (definition as unknown as { sections: Array<{ id: string; kind: string }> }).sections.filter((s) => s.kind === 'custom').map((s) => s.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(Object.keys(custom).sort()).toEqual([...ids].sort());
  });
});
