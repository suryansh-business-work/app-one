import { describe, expect, it } from 'vitest';
import {
  clamp01,
  coverProgress,
  damp,
  easeInOut,
  enterProgress,
  lerp,
  pinProgress,
  segment,
  settled,
  stepOf,
  stepScrollOffset,
  throughProgress,
} from '../../src/scripts/motion-math';

describe('clamp01 and lerp', () => {
  it('clamps to 0..1', () => {
    expect(clamp01(-3)).toBe(0);
    expect(clamp01(0.4)).toBe(0.4);
    expect(clamp01(9)).toBe(1);
    expect(clamp01(-0)).toBe(0);
    expect(clamp01(Number.NaN)).toBe(0);
  });
  it('interpolates', () => {
    expect(lerp(10, 20, 0)).toBe(10);
    expect(lerp(10, 20, 0.5)).toBe(15);
    expect(lerp(10, 20, 1)).toBe(20);
  });
});

describe('segment', () => {
  it('is 0 before, 1 after, linear between', () => {
    expect(segment(0.1, 0.2, 0.6)).toBe(0);
    expect(segment(0.4, 0.2, 0.6)).toBeCloseTo(0.5);
    expect(segment(0.9, 0.2, 0.6)).toBe(1);
  });
});

describe('easeInOut', () => {
  it('is symmetric, starts at 0 and ends at 1', () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(0.25)).toBeCloseTo(0.125);
    expect(easeInOut(0.5)).toBe(0.5);
    expect(easeInOut(0.75)).toBeCloseTo(0.875);
    expect(easeInOut(1)).toBe(1);
  });
});

describe('pinProgress', () => {
  it('is 0 until the track sticks, 1 when it releases', () => {
    expect(pinProgress(300, 3000, 1000)).toBe(0);
    expect(pinProgress(0, 3000, 1000)).toBe(0);
    expect(pinProgress(-1000, 3000, 1000)).toBe(0.5);
    expect(pinProgress(-2000, 3000, 1000)).toBe(1);
    expect(pinProgress(-9000, 3000, 1000)).toBe(1);
  });
  it('never divides by zero when the track is not taller than the viewport', () => {
    expect(pinProgress(-10, 800, 1000)).toBe(1);
  });
});

describe('throughProgress', () => {
  it('runs from entering to leaving', () => {
    expect(throughProgress(1000, 500, 1000)).toBe(0);
    expect(throughProgress(250, 500, 1000)).toBe(0.5);
    expect(throughProgress(-500, 500, 1000)).toBe(1);
    expect(throughProgress(5000, 500, 1000)).toBe(0);
  });
  it('handles an empty element', () => {
    expect(throughProgress(500, 0, 1000)).toBeCloseTo(0.4995, 3);
  });
});

describe('enterProgress', () => {
  it('is 0 below the fold and 1 once settled', () => {
    expect(enterProgress(1000, 1000)).toBe(0);
    expect(enterProgress(625, 1000)).toBe(0.5);
    expect(enterProgress(250, 1000)).toBe(1);
    expect(enterProgress(-100, 1000)).toBe(1);
  });
  it('accepts another settle point', () => {
    expect(enterProgress(500, 1000, 0.5)).toBe(1);
  });
});

describe('coverProgress', () => {
  it('is 1 once the element has fully entered', () => {
    expect(coverProgress(1000, 800, 1000)).toBe(0);
    expect(coverProgress(600, 800, 1000)).toBe(0.5);
    expect(coverProgress(200, 800, 1000)).toBe(1);
    expect(coverProgress(-300, 800, 1000)).toBe(1);
  });
  it('handles an empty element', () => {
    expect(coverProgress(500, 0, 1000)).toBe(1);
  });
});

describe('stepOf', () => {
  it('splits progress into equal steps and never overflows', () => {
    expect(stepOf(0, 6)).toBe(0);
    expect(stepOf(0.17, 6)).toBe(1);
    expect(stepOf(0.5, 6)).toBe(3);
    expect(stepOf(1, 6)).toBe(5);
    expect(stepOf(7, 6)).toBe(5);
    expect(stepOf(-1, 6)).toBe(0);
  });
});

describe('stepScrollOffset', () => {
  it('lands in the middle of a step slice', () => {
    expect(stepScrollOffset(3000, 1000, 0, 4)).toBe(250);
    expect(stepScrollOffset(3000, 1000, 3, 4)).toBe(1750);
    expect(stepOf(stepScrollOffset(3000, 1000, 2, 6) / 2000, 6)).toBe(2);
  });
  it('is 0 when there is nothing to scroll', () => {
    expect(stepScrollOffset(500, 1000, 2, 4)).toBe(0);
  });
});

describe('damp and settled', () => {
  it('moves towards the target without overshooting', () => {
    const a = damp(0, 1, 10, 1 / 60);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(1);
    expect(damp(0, 1, 10, 0)).toBe(0);
    expect(damp(0, 1, 10, 100)).toBeCloseTo(1);
  });
  it('detects when two values are close enough', () => {
    expect(settled(1, 1.0001)).toBe(true);
    expect(settled(1, 1.01)).toBe(false);
    expect(settled(1, 1.01, 0.1)).toBe(true);
  });
});
