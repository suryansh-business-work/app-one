import { describe, expect, it } from 'vitest';
import { chatsPath, recordPath, searchPath } from './api.ts';
import { custom } from './custom.tsx';
import { API, definition } from './fixtures.ts';

describe('the Intel API', () => {
  it('leaves empty values out of a query and escapes the rest', () => {
    expect(chatsPath('acme', '', false)).toBe(`${API}/chats`);
    expect(chatsPath('acme', 'a b', true)).toBe(`${API}/chats?q=a+b&archived=true`);
    expect(searchPath('acme', 'x', ['crm', 'hr'])).toBe(`${API}/search?q=x&portals=crm%2Chr`);
    expect(recordPath('acme', { portal: 'crm', module: 'deals', record: 'a/b', title: '' })).toBe(`${API}/records/crm/deals/a%2Fb`);
  });

  it('has a page for every section of its own', () => {
    for (const s of definition.sections) if (s.kind === 'custom') expect(custom[s.id], s.id).toBeDefined();
    expect(custom.overview).toBeDefined();
  });
});
