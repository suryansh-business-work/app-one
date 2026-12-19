import { describe, expect, it } from 'vitest';
import portal from '../../portal.json';
import { custom } from './custom.tsx';
import { Dashboard } from './Dashboard.tsx';
import { Flows } from './Flows.tsx';

describe('custom sections', () => {
  it('maps every custom section of portal.json to its page', () => {
    expect(Object.keys(custom).sort()).toEqual(portal.sections.filter((s) => s.kind === 'custom').map((s) => s.id).sort());
    expect(custom.dashboard).toBe(Dashboard);
    expect(custom.flows).toBe(Flows);
  });
});
