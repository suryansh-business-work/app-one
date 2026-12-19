import { expect, it } from 'vitest';
import { described, read, written } from './times.ts';

it('reads the usual times and writes them back the same', () => {
  for (const [cron, every, words] of [
    ['*/15 * * * *', 'minutes', 'Every 15 minutes'], ['20 * * * *', 'hour', 'Every hour at minute 20'], ['5 9 * * *', 'day', 'Every day at 09:05'],
    ['30 17 * * mon,wed', 'week', 'mon, wed at 17:30'], ['0 8 1 * *', 'month', 'Day 1 of every month at 08:00'],
  ] as const) {
    expect(read(cron).every).toBe(every);
    expect(written(read(cron))).toBe(cron);
    expect(described(cron)).toBe(words);
  }
  expect(read('0 9 * * mon-fri').days).toEqual(['mon', 'tue', 'wed', 'thu', 'fri']);
});

it('leaves everything else as it is written', () => {
  for (const cron of ['', '0 9 * 1 *', '1,2 9 * * *', '0 9-17 * * *', '0 9 1 * mon', '0 9 * * 1', '0 9 * * fri-mon', '0 9 * *']) {
    expect(read(cron).every).toBe('custom');
    expect(described(cron)).toBe(cron);
  }
  expect(written({ ...read('0 9 * * *'), time: '' })).toBe('0 0 * * *');
});
