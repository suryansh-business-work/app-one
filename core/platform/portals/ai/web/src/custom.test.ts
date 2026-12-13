import { describe, expect, it } from 'vitest';
import { custom } from './custom.tsx';
import { Dashboard } from './Dashboard.tsx';
import { Flows } from './Flows.tsx';

describe('custom sections', () => {
  it('maps every custom section of portal.json to its page', () => {
    expect(Object.keys(custom).sort()).toEqual([
      'dashboard', 'features-dashboard', 'flows', 'history', 'library-dashboard', 'limit-settings', 'limits', 'models', 'monitoring-settings', 'requests',
    ]);
    expect(custom.dashboard).toBe(Dashboard);
    expect(custom.flows).toBe(Flows);
  });
});
