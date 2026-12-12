import { describe, expect, it } from 'vitest';
import { addDays, calendarDays, eachDay, isDay, lastDayOf, monthGrid, overlaps, parseMonth, roundDays, shiftMonth, totalDays, weekdayNumbers, weekdayOf, workingDays } from './dates.ts';

describe('day keys', () => {
  it('moves across month, year and leap-day boundaries', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('not-a-date', 3)).toBe('not-a-date');
  });

  it('names the weekday, and -1 for a key that is not a date', () => {
    expect(weekdayOf('2026-11-28')).toBe(6);
    expect(weekdayOf('2026-11-30')).toBe(1);
    expect(weekdayOf('2026-02-30')).toBe(-1);
    expect(isDay('2026-02-29')).toBe(false);
  });

  it('walks every day inclusive, and nothing when the range is backwards', () => {
    expect(eachDay('2026-01-30', '2026-02-02')).toEqual(['2026-01-30', '2026-01-31', '2026-02-01', '2026-02-02']);
    expect(eachDay('2026-02-02', '2026-01-30')).toEqual([]);
    expect(calendarDays('2026-01-01', '2026-01-31')).toBe(31);
  });

  it('finds month ends and shifts months', () => {
    expect(lastDayOf('2026-02')).toBe('2026-02-28');
    expect(lastDayOf('2028-02')).toBe('2028-02-29');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(parseMonth('2026-13')).toBeNull();
    expect(overlaps('2026-12-01', '2026-12-05', '2026-12-05', '2026-12-09')).toBe(true);
    expect(overlaps('2026-12-01', '2026-12-04', '2026-12-05', '2026-12-09')).toBe(false);
  });

  it('lays a month out in Monday-first weeks', () => {
    const weeks = monthGrid('2026-12');
    // 1 December 2026 is a Tuesday.
    expect(weeks[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });
});

describe('working days', () => {
  it('skips weekly days off and holidays, and counts half days', () => {
    const offs = weekdayNumbers(['sat', 'sun', 'nope']);
    expect(offs).toEqual([6, 0]);
    const days = workingDays('2026-11-27', '2026-12-01', false, offs, ['2026-11-30']);
    expect(days).toEqual([['2026-11-27', 1], ['2026-12-01', 1]]);
    expect(totalDays(days)).toBe(2);
    expect(totalDays(workingDays('2026-11-27', '2026-11-27', true, offs, []))).toBe(0.5);
    expect(roundDays(1 / 3)).toBe(0.33);
  });
});
