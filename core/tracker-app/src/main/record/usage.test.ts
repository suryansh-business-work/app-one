import { describe, expect, it } from 'vitest';
import { Usage } from './usage.ts';
import { ClockWatch } from './watch.ts';

describe('Usage', () => {
  it('credits the time between two looks to what was in front', () => {
    const usage = new Usage();
    usage.begin(0);
    usage.look({ name: 'Editor', title: 'a.ts' }, 0);
    usage.look({ name: 'Editor', title: 'b.ts' }, 5000);
    usage.look(null, 15_000);
    usage.look({ name: 'Browser', title: '' }, 20_000);
    expect(usage.list(21_000, true)).toEqual([{ name: 'Editor', title: 'b.ts', ms: 10_000 }, { name: 'Editor', title: 'a.ts', ms: 5000 }, { name: 'Browser', ms: 1000 }]);
  });

  it('gives no window names unless they are wanted', () => {
    const usage = new Usage();
    usage.begin(0);
    usage.look({ name: 'Editor', title: 'secret.ts' }, 0);
    usage.look({ name: 'Editor', title: 'other.ts' }, 3000);
    expect(usage.list(5000, false)).toEqual([{ name: 'Editor', ms: 5000 }]);
  });

  it('keeps 40 entries at most and adds up the rest', () => {
    const usage = new Usage();
    usage.begin(0);
    let at = 0;
    for (let n = 1; n <= 50; n += 1) {
      usage.look({ name: `App ${n}`, title: '' }, at);
      at += n * 1000;
    }
    const list = usage.list(at, true);
    expect(list).toHaveLength(40);
    expect(list[0]).toEqual({ name: 'App 50', ms: 50_000 });
    expect(list.at(-1)).toEqual({ name: 'Other', ms: 66_000 });
    expect(list.reduce((sum, { ms }) => sum + ms, 0)).toBe(at);
  });

  it('cuts long names, names the nameless, and forgets all on a pause', () => {
    const usage = new Usage();
    usage.begin(0);
    usage.look({ name: 'x'.repeat(200), title: 'y'.repeat(500) }, 0);
    usage.look({ name: '', title: '' }, 1000);
    const [first, second] = usage.list(1500, true);
    expect([first!.name.length, first!.title!.length, second!.name]).toEqual([100, 300, 'Other']);
    usage.clear();
    expect(usage.list(9000, true)).toEqual([]);
  });

  it('carries the app in front over to the next interval, and moves with the clock', () => {
    const usage = new Usage();
    usage.begin(0);
    usage.look({ name: 'Editor', title: '' }, 0);
    usage.begin(10_000);
    usage.shift(100_000);
    expect(usage.list(112_000, true)).toEqual([{ name: 'Editor', ms: 2000 }]);
  });
});

describe('ClockWatch', () => {
  const setup = () => {
    const at = { now: 1_000_000, mono: 0 };
    const watch = new ClockWatch({ now: () => at.now, mono: () => at.mono });
    return (now: number, mono: number) => {
      at.now += now;
      at.mono += mono;
      return watch.look();
    };
  };

  it('sees nothing in normal seconds', () => {
    const pass = setup();
    expect(pass(1000, 1001)).toMatchObject({ shift: 0, gap: 0 });
  });

  it('tells a changed clock from a sleeping computer', () => {
    const pass = setup();
    expect(pass(3_601_000, 1000)).toEqual({ shift: 3_600_000, gap: 0, last: 4_600_000 });
    expect(pass(600_000, 600_000)).toEqual({ shift: 0, gap: 600_000, last: 4_601_000 });
    expect(pass(-60_000, 1000).shift).toBe(-61_000);
  });
});
