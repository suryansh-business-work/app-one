import { describe, expect, it } from 'vitest';
import {
  BAYS,
  COLUMNS,
  END_DAY,
  SHOTS,
  STEPS,
  STEP_DAYS,
  bayPosition,
  clamp,
  dayAt,
  dayLabel,
  scrollProgress,
  shipProgress,
  shippedCount,
  shotAt,
  smooth,
  stepAt,
} from '../../src/scripts/floor';

describe('build floor data', () => {
  it('has sixteen distinct bays, a shot per step and a day per step boundary', () => {
    expect(BAYS).toHaveLength(16);
    expect(new Set(BAYS.map((b) => b.kind)).size).toBe(16);
    expect(SHOTS).toHaveLength(STEPS.length);
    expect(STEP_DAYS).toHaveLength(STEPS.length + 1);
    expect(Math.max(...BAYS.map((b) => b.day))).toBeLessThan(END_DAY);
  });

  it('states the launch times the site gives elsewhere', () => {
    const when = Object.fromEntries(BAYS.map((b) => [b.kind, b.when]));
    expect(when).toMatchObject({ mweb: 'Day 30 + 1', ios: 'Day 30 + App Store review', android: 'Day 30 + Play review', launch: 'Day 30' });
  });

  it('labels every bay with the day the counter shows when it ships', () => {
    for (const b of BAYS.filter((x) => x.day <= 7)) expect(dayLabel(b.day)).toBe(`Day ${b.when.slice(4).padStart(2, '0')} of 30`);
  });
});

describe('maths', () => {
  it('clamps and eases', () => {
    expect(clamp(-1)).toBe(0);
    expect(clamp(2)).toBe(1);
    expect(clamp(5, 0, 10)).toBe(5);
    expect(smooth(0)).toBe(0);
    expect(smooth(0.5)).toBe(0.5);
    expect(smooth(3)).toBe(1);
  });

  it('turns the section box into scroll progress', () => {
    expect(scrollProgress(100, 3000, 800)).toBe(0);
    expect(scrollProgress(-1100, 3000, 800)).toBe(0.5);
    expect(scrollProgress(-5000, 3000, 800)).toBe(1);
    expect(scrollProgress(0, 500, 800)).toBe(0);
  });

  it('maps progress to steps and days', () => {
    expect(stepAt(0)).toBe(0);
    expect(stepAt(0.5)).toBe(3);
    expect(stepAt(1)).toBe(STEPS.length - 1);
    expect(dayAt(0)).toBe(0);
    expect(dayAt(1 / STEPS.length)).toBeCloseTo(STEP_DAYS[1]);
    expect(dayAt(1)).toBe(END_DAY);
    expect(dayAt(-1)).toBe(0);
  });

  it('opens a gate over the last quarter day before the part ships', () => {
    expect(shipProgress(3, 2.7)).toBe(0);
    expect(shipProgress(3, 2.875)).toBe(0.5);
    expect(shipProgress(3, 3)).toBe(1);
  });

  it('counts shipped parts, leaving the store reviews for last', () => {
    expect(shippedCount(0)).toBe(0);
    expect(shippedCount(1)).toBe(4);
    expect(shippedCount(8)).toBe(14);
    expect(shippedCount(END_DAY)).toBe(16);
  });

  it('labels the day', () => {
    expect(dayLabel(0)).toBe('Day 00 of 30');
    expect(dayLabel(2.2)).toBe('Day 10 of 30');
    expect(dayLabel(7)).toBe('Day 30 of 30');
    expect(dayLabel(7.5)).toBe('Day 30 + 1');
    expect(dayLabel(9)).toBe('Day 30 + store review');
    expect(dayLabel(END_DAY)).toBe('Live everywhere');
  });

  it('lays the bays out in rows, centred on the origin', () => {
    const first = bayPosition(0);
    const last = bayPosition(BAYS.length - 1);
    expect(first[0]).toBeCloseTo(-last[0]);
    expect(first[1]).toBeCloseTo(-last[1]);
    expect(bayPosition(COLUMNS)[1]).toBeLessThan(first[1]);
  });

  it('holds each shot at its step and eases between them', () => {
    expect(shotAt(0)).toEqual(SHOTS[0]);
    expect(shotAt(0.5 / STEPS.length)).toEqual(SHOTS[0]);
    expect(shotAt(1.5 / STEPS.length)).toEqual(SHOTS[1]);
    expect(shotAt(1)).toEqual(SHOTS[SHOTS.length - 1]);
    const mid = shotAt(1 / STEPS.length);
    expect(mid.pos[2]).toBeCloseTo(((SHOTS[0]?.pos[2] ?? 0) + (SHOTS[1]?.pos[2] ?? 0)) / 2);
  });
});
