import { describe, expect, it } from 'vitest';
import { diffLines } from './diff.ts';

/** The difference as a patch shows it. */
const patch = (before: string, after: string) => diffLines(before, after).map((l) => `${{ same: ' ', added: '+', removed: '-' }[l.kind]}${l.text}`);

describe('what changed between two texts', () => {
  it('keeps the lines both have, in order', () => {
    expect(patch('a\nb\nc', 'a\nb\nc')).toEqual([' a', ' b', ' c']);
    expect(patch('a\nb\nc', 'a\nx\nc')).toEqual([' a', '-b', '+x', ' c']);
  });

  it('adds before and after what stays', () => {
    expect(patch('b', 'a\nb\nc')).toEqual(['+a', ' b', '+c']);
    expect(patch('a\nb\nc', 'b')).toEqual(['-a', ' b', '-c']);
  });
});
