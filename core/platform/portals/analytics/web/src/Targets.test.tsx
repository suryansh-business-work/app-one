import { mockApi } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, member, show, tile, toast } from './fixtures.ts';
import { TileCard } from './Shared.tsx';

const signups = { ...tile('growth-signups', 'Sign-ups', 30, 20), monthly: true };

describe('targets', () => {
  it('says in words whether a figure met its target', () => {
    show(
      <>
        <TileCard tile={{ ...signups, target: { goal: 100, line: 25, met: true } }} />
        <TileCard tile={{ ...tile('product-bounce-rate', 'Bounce rate', 60, 50, 'percent', false), target: { goal: 40, line: 40, met: false } }} />
        <TileCard tile={{ ...tile('product-weekly', 'People a week', null, null), target: { goal: 10, line: 10, met: null } }} />
      </>,
    );
    expect(screen.getByLabelText('Sign-ups')).toHaveTextContent('Target at least 25: met');
    expect(screen.getByLabelText('Bounce rate')).toHaveTextContent('Target at most 40%: missed');
    expect(screen.getByLabelText('People a week')).toHaveTextContent(/Target at least 10$/);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('sets a target for a month, and checks it first', async () => {
    const api = mockApi({ [`PUT ${API}/targets/growth-signups`]: { key: 'growth-signups', target: 120 } });
    const changed = vi.fn();
    show(<TileCard tile={signups} onTarget={changed} />);
    await userEvent.click(screen.getByRole('button', { name: 'Set target: Sign-ups' }));
    const input = screen.getByLabelText('Target a month');
    expect(screen.getByText(/Set it for a month of 30 days/)).toBeInTheDocument();
    await userEvent.type(input, 'many');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Use a number from 0 up, or leave it empty for no target')).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
    await userEvent.clear(input);
    await userEvent.type(input, '120');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await toast('Target saved.');
    expect(api.calls[0]?.body).toEqual({ value: 120 });
    expect(changed).toHaveBeenCalledOnce();
  });

  it('shows durations in minutes, and takes a target away', async () => {
    const api = mockApi({ [`PUT ${API}/targets/product-avg-session`]: { key: 'product-avg-session', target: null } });
    show(<TileCard tile={{ ...tile('product-avg-session', 'Average session', 90_000, null, 'duration', false), target: { goal: 120_000, line: 120_000, met: true } }} onTarget={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Change target: Average session' }));
    const input = screen.getByLabelText('Target (minutes)');
    expect(input).toHaveValue('2');
    expect(screen.getByText('The same for every period.')).toBeInTheDocument();
    expect(screen.getByText(/Met at this figure or below/)).toBeInTheDocument();
    await userEvent.clear(input);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await toast('Target removed.');
    expect(api.calls[0]?.body).toEqual({ value: null });
  });

  it('can be left, and is not offered to members', async () => {
    const { unmount } = show(<TileCard tile={signups} onTarget={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Set target: Sign-ups' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unmount();
    show(<TileCard tile={signups} onTarget={vi.fn()} />, member);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
