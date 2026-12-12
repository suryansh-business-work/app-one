import { describe, expect, it } from 'vitest';
import { tile } from './fixtures.ts';
import { changeLine, changeOf, formatDuration, formatFigure, personLabel } from './format.ts';

describe('figures', () => {
  it('writes durations in the largest short unit', () => {
    expect(formatDuration(850)).toBe('850 ms');
    expect(formatDuration(12_400)).toBe('12.4 sec');
    expect(formatDuration(2_310_000)).toBe('38.5 min');
    expect(formatDuration(9_000_000)).toBe('2.5 h');
    expect(formatDuration(null)).toBe('—');
  });

  it('writes each format', () => {
    expect(formatFigure(12.26, 'percent')).toBe('12.3%');
    expect(formatFigure(4, 'days')).toBe('4 days');
    expect(formatFigure(75, 'seconds')).toBe('75 sec');
    expect(formatFigure(1500, 'currency')).toContain('1,500');
    expect(formatFigure(null, 'number')).toBe('—');
  });

  it('reads a change against the period before, and whether it is good news', () => {
    expect(changeOf({ value: 12, previous: 10 })).toBe(20);
    expect(changeOf({ value: 12, previous: 0 })).toBeNull();
    expect(changeLine(tile('a', 'A', 12, 10))).toEqual({ text: '+20% vs the period before', tone: 'good' });
    expect(changeLine(tile('a', 'A', 12, 10, 'percent', false)).tone).toBe('bad');
    expect(changeLine(tile('a', 'A', 5, null)).text).toBe('No earlier figure to compare');
  });

  it('names visitors by their device', () => {
    expect(personLabel('d:abcdef123456')).toBe('Visitor abcdef12');
    expect(personLabel('u-1')).toBe('u-1');
  });
});
