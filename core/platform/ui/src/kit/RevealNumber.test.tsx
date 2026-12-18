import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api.ts';
import { renderPage, sessionAs } from '../testing.tsx';
import { RevealNumber } from './RevealNumber.tsx';

describe('RevealNumber', () => {
  it('shows the full number on request and hides it again', async () => {
    const reveal = vi.fn(async () => '123456789012');
    renderPage(<RevealNumber masked="•••• 9012" reveal={reveal} />);
    expect(screen.getByText('•••• 9012')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reveal' }));
    expect(await screen.findByText('123456789012')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.getByText('•••• 9012')).toBeInTheDocument();
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it('says why it could not', async () => {
    renderPage(<RevealNumber masked="•••• 9012" reveal={() => Promise.reject(new ApiError(404, 'No bank account number is on file.'))} />);
    await userEvent.click(screen.getByRole('button', { name: 'Reveal' }));
    expect(await screen.findByText('No bank account number is on file.')).toBeInTheDocument();
  });

  it('offers nothing to members, or without a number', () => {
    const { unmount } = renderPage(<RevealNumber masked="•••• 9012" reveal={vi.fn()} />, { session: sessionAs('demo', 'member') });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    unmount();
    renderPage(<RevealNumber masked="" reveal={vi.fn()} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
