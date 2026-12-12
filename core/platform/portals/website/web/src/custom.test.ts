import { describe, expect, it } from 'vitest';
import portal from '../../portal.json';
import { custom } from './custom.tsx';

describe('custom sections', () => {
  it('has a page for every custom section in portal.json, and no other', () => {
    const ids = (portal.sections as Array<{ id: string; kind: string }>).filter((s) => s.kind === 'custom').map((s) => s.id).sort();
    expect(Object.keys(custom).sort()).toEqual(ids);
  });
});
