import { describe, expect, it } from 'vitest';
import { custom } from './custom.tsx';
import { definition } from './fixtures.ts';

describe('custom sections', () => {
  it('has a page for every custom section, the bell in the header, and no others', () => {
    const ids = definition.sections.filter((s) => s.kind === 'custom').map((s) => s.id).sort();
    expect(Object.keys(custom).sort()).toEqual([...ids, 'header'].sort());
  });
});
