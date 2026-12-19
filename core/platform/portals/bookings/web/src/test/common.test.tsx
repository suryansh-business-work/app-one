import { ApiError } from '@dashapp/platform-ui';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { free, span, wall, when } from '../common.tsx';
import { Price, useQuote } from '../quote.tsx';
import { quote } from './fixtures.tsx';

describe('moments', () => {
  it('are told where they happen, also around the clock change', () => {
    expect(wall('2027-03-28T00:30:00Z', 'Europe/Berlin')).toBe('2027-03-28T01:30');
    expect(wall('2027-03-28T01:30:00Z', 'Europe/Berlin')).toBe('2027-03-28T03:30');
    expect(when('', 'UTC')).toBe('—');
  });

  it('show the second day of an evening that goes on after midnight', () => {
    expect(span('2027-03-01T10:00:00Z', '2027-03-01T11:30:00Z', 'UTC')).toMatch(/^10:00.am – 11:30.am$/i);
    expect(span('2027-03-01T22:00:00Z', '2027-03-02T01:00:00Z', 'UTC')).toMatch(/^10:00.pm – .*2/i);
  });

  it('a price of nothing is free', () => expect(free(0)).toBe('Free'));
});

describe('the price', () => {
  const euro = (n: number) => `${n} EUR`;

  it('says how it comes together', () => {
    render(<Price money={euro} answer={{ wish: '', problem: '', coupon: '', quote: quote({ each: 20, people: 3, rule: 'Weekend', discount: 10, coupon: 'TEN', total: 50, now: 25 }) }} />);
    expect(screen.getByText('Price: 50 EUR')).toBeInTheDocument();
    expect(screen.getByText('20 EUR × 3 people · Weekend · 10 EUR off with TEN')).toBeInTheDocument();
    expect(screen.getByText('25 EUR of it now, the rest at the visit.')).toBeInTheDocument();
  });

  it('says when there is nothing to pay, and why there is no price', () => {
    const { rerender } = render(<Price money={euro} answer={{ wish: '', problem: '', coupon: '', quote: quote({ total: 0 }) }} />);
    expect(screen.getByText('Nothing to pay')).toBeInTheDocument();
    rerender(<Price money={euro} answer={{ wish: '', problem: 'This time is taken.', coupon: '', quote: null }} />);
    expect(screen.getByText('This time is taken.')).toBeInTheDocument();
  });

  function Asks({ ask, wish }: { ask: Parameters<typeof useQuote>[0]; wish: object | null }) {
    const answer = useQuote(ask, wish);
    return <p>{answer ? `${answer.quote?.total ?? 'none'}/${answer.problem}/${answer.coupon}` : 'asking'}</p>;
  }

  it('is asked again when the wish changes, and an answer that comes late is left out', async () => {
    const late: Array<() => void> = [];
    const slow = () => new Promise<ReturnType<typeof quote>>((done) => { late.push(() => done(quote({ total: 1 }))); });
    const ask = vi.fn((wish: unknown) => ((wish as { guests: number }).guests === 1 ? slow() : Promise.resolve(quote({ total: 2 }))));
    const { rerender } = render(<Asks ask={ask} wish={{ guests: 1 }} />);
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    rerender(<Asks ask={ask} wish={{ guests: 2 }} />);
    expect(await screen.findByText('2//')).toBeInTheDocument();
    late[0]!();
    await Promise.resolve();
    expect(screen.getByText('2//')).toBeInTheDocument();
    rerender(<Asks ask={ask} wish={null} />);
    expect(await screen.findByText('asking')).toBeInTheDocument();
  });

  it('tells a wrong coupon from another problem', async () => {
    const { unmount } = render(<Asks ask={() => Promise.reject(new ApiError(400, 'No.', { coupon: 'Unknown code.' }))} wish={{ a: 1 }} />);
    expect(await screen.findByText('none//Unknown code.')).toBeInTheDocument();
    unmount();
    render(<Asks ask={() => Promise.reject(new ApiError(409, 'Taken.'))} wish={{ a: 1 }} />);
    expect(await screen.findByText('none/Taken./')).toBeInTheDocument();
    cleanup();
    render(<Asks ask={() => Promise.reject(new Error('No connection.'))} wish={{ a: 1 }} />);
    expect(await screen.findByText(/^none\/.+\/$/)).toBeInTheDocument();
  });
});
