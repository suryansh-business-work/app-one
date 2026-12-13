import { describe, expect, it } from 'vitest';
import { custom } from './custom.tsx';
import { definition } from './fixtures.ts';

describe('custom', () => {
  it('has a page for every custom section of the portal', () => {
    const wanted = definition.sections.filter((s) => s.kind === 'custom').map((s) => s.id);
    expect(wanted.length).toBeGreaterThan(0);
    for (const id of wanted) expect(custom[id], id).toBeTypeOf('function');
  });
});
