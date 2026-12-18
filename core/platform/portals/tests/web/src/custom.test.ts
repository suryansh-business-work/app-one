import { describe, expect, it } from 'vitest';
import { change, duration, percent } from './api.ts';
import { Cases } from './Cases.tsx';
import { Ci } from './Ci.tsx';
import { custom } from './custom.tsx';
import { definition } from './fixtures.ts';
import { Flaky } from './Flaky.tsx';
import { ManualRuns } from './ManualRuns.tsx';
import { Quality } from './Quality.tsx';
import { Runs } from './Runs.tsx';
import { Settings } from './Settings.tsx';

describe('custom sections', () => {
  it('gives every custom section of portal.json its page', () => {
    expect(custom).toEqual({ quality: Quality, runs: Runs, flaky: Flaky, ci: Ci, cases: Cases, 'manual-runs': ManualRuns, settings: Settings });
    expect(definition.sections.filter((s) => s.kind === 'custom').map((s) => s.id)).toEqual(Object.keys(custom));
  });
});

describe('figures', () => {
  it('writes percentages, durations and changes for people', () => {
    expect([percent(null), percent(undefined), percent(88.888), percent(100)]).toEqual(['—', '—', '88.9%', '100%']);
    expect([null, 320.4, 12_430, 185_000].map(duration)).toEqual(['—', '320 ms', '12.4 s', '3 min 5 s']);
    expect([null, 0, 3, -2].map((n) => change(n, String))).toEqual(['—', 'No change', '+3', '−2']);
  });
});
