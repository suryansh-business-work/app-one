import { mockApi } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { RetentionAnswer } from './api.ts';
import { API, show, window2 } from './fixtures.ts';
import { Retention } from './Retention.tsx';

const table: RetentionAnswer = {
  window: window2,
  retention: { offsets: [1, 2], rows: [{ cohort: '2026-11-30', size: 4, retained: [50, null] }], average: [50, null] },
  truncated: false,
};

describe('Retention', () => {
  it('shows cohorts, with blanks for weeks still to come', async () => {
    const api = mockApi({ [`GET ${API}/retention`]: table });
    show(<Retention title="Retention" />);
    expect(await screen.findByText('2026-11-30')).toBeInTheDocument();
    expect(screen.getAllByText('50%')).toHaveLength(2);
    expect(screen.getByRole('columnheader', { name: 'Week 2' })).toBeInTheDocument();
    const first = api.calls[0]!;
    expect([first.query.get('days'), first.query.get('basis'), first.query.get('weekly')]).toEqual(['90', 'first-seen', 'true']);
  });

  it('switches to sign-ups and to daily cohorts', async () => {
    const api = mockApi({ [`GET ${API}/retention`]: table });
    show(<Retention title="Retention" />);
    await screen.findByText('2026-11-30');
    await userEvent.click(screen.getByRole('combobox', { name: 'Started when' }));
    await userEvent.click(screen.getByRole('option', { name: 'Signed up (sign_up event)' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Weekly cohorts' }));
    const last = api.calls.at(-1)!;
    expect([last.query.get('basis'), last.query.get('weekly')]).toEqual(['signed-up', 'false']);
    expect(await screen.findByRole('columnheader', { name: 'Day 1' })).toBeInTheDocument();
  });

  it('says when nobody started', async () => {
    mockApi({ [`GET ${API}/retention`]: { ...table, retention: { offsets: [1], rows: [], average: [null] } } });
    show(<Retention title="Retention" />);
    expect(await screen.findByText('Nobody started in this period.')).toBeInTheDocument();
  });
});
