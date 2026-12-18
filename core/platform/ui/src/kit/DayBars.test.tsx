import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DayBars } from './DayBars.tsx';

const heights = (item: Element) => [...item.querySelectorAll('[aria-hidden]')].map((part) => getComputedStyle(part).height);

it('draws each day from its parts, as high as the busiest day, and says the figures in words', () => {
  render(<DayBars
    label="Requests per day"
    bars={[
      { key: '1', text: '1 March: 3 requests, 1 failed', parts: [{ value: 2, color: 'primary.main' }, { value: 1, color: 'error.main' }] },
      { key: '2', text: '2 March: 4 requests, 0 failed', parts: [{ value: 4, color: 'primary.main' }, { value: 0, color: 'error.main' }] },
    ]}
  />);
  const days = screen.getByRole('list', { name: 'Requests per day' }).children;
  expect(days[0]).toHaveTextContent('1 March: 3 requests, 1 failed');
  expect(heights(days[0]!)).toEqual(['50%', '25%']);
  expect(heights(days[1]!)).toEqual(['100%']);
});

it('fits a quarter of a year on a phone', () => {
  render(<DayBars label="Uptime" bars={Array.from({ length: 90 }, (_, i) => ({ key: `${i}`, text: `Day ${i}`, parts: [{ value: 1, color: 'success.main' }] }))} />);
  expect(getComputedStyle(screen.getByRole('list', { name: 'Uptime' })).gap).toBe('1px');
});

it('stays empty for days without any figures', () => {
  render(<DayBars label="Cost" height={40} bars={[{ key: '1', text: '1 March: nothing', parts: [{ value: 0, color: 'primary.main' }] }]} />);
  expect(screen.getByRole('list', { name: 'Cost' })).toHaveStyle({ height: '40px' });
  expect(heights(screen.getByRole('listitem'))).toEqual([]);
});
