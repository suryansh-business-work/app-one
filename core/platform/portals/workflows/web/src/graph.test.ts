import { describe, expect, it } from 'vitest';
import { catalog, drawing, step } from './fixtures.ts';
import * as g from './graph.ts';

const d = drawing();
const keys = (s: Parameters<typeof g.exitsOf>[1]) => g.exitsOf(catalog, s).map((e) => e.key);

describe('steps', () => {
  it('have the exits of their kind, one per choice and those their settings open', () => {
    expect(keys(step('a', 'start'))).toEqual(['next']);
    expect(keys(step('a', 'finish'))).toEqual([]);
    expect(keys(step('a', 'gone'))).toEqual([]);
    expect(g.exitsOf(catalog, step('a', 'loop')).map((e) => e.label)).toEqual(['each item', 'done']);
    expect(g.exitsOf(catalog, step('a', 'switch', { config: { options: [{ key: 'x' }, {}] } })).map((e) => e.label)).toEqual(['x', '?', 'other']);
    expect(keys(step('a', 'ai_decide', { config: { options: 'odd', whenUnsure: 'branch', onError: 'branch' } }))).toEqual(['unsure', 'error']);
    expect(keys(step('a', 'approval', { config: { whenExpired: 'branch' } }))).toEqual(['approved', 'rejected', 'expired']);
  });

  it('are called by their title, else their kind', () => {
    expect(g.nameOf(catalog, d.nodes[1])).toBe('Is it urgent?');
    expect(g.nameOf(catalog, step('a', 'merge'))).toBe('Merge');
    expect(g.nameOf(catalog, step('a', 'gone'))).toBe('gone');
  });

  it('have a place for every line', () => {
    expect(g.inletOf({ x: 10, y: 20 })).toEqual({ x: 10, y: 44 });
    expect(g.outletOf({ x: 0, y: 0 }, 1)).toEqual({ x: g.WIDTH, y: g.HEAD + g.ROW * 1.5 });
    expect(g.curve({ x: 0, y: 0 }, { x: 10, y: 5 })).toBe('M 0 0 C 40 0, -30 5, 10 5');
    expect(g.bounds(d, catalog)).toMatchObject({ x: 60, y: 80, width: 750 });
  });
});

describe('connections', () => {
  it('never lead to the start or around in a circle', () => {
    expect(g.whyNot(d, 'mail', 'start')).toMatch('start');
    expect(g.whyNot(d, 'mail', 'ask')).toMatch('circle');
    expect(g.whyNot(d, 'ask', 'ask')).toMatch('circle');
    expect(g.whyNot(d, 'ask', 'mail')).toBeNull();
  });

  it('are made once and can be cut', () => {
    const edge = { from: 'ask', exit: 'no', to: 'mail' };
    const more = g.connected(d, edge);
    expect(more.edges).toHaveLength(3);
    expect(g.connected(more, { ...edge })).toBe(more);
    expect(g.cut(more, { ...edge }).edges).toEqual(d.edges);
    expect(g.before(more, 'mail')).toEqual(['ask', 'start']);
  });
});

describe('changes', () => {
  it('move and change one step', () => {
    expect(g.moved(d, 'mail', 613, 88).nodes[2]).toMatchObject({ x: 610, y: 90 });
    expect(g.changed(d, 'mail', { title: 'Tell them' }).nodes[2].title).toBe('Tell them');
  });

  it('add a step behind the selected one, into a connection or behind the last one', () => {
    const behind = g.added(d, catalog, 'merge', 'ask', null);
    expect(behind.id).toBe('merge_3');
    expect(behind.drawing.edges).toContainEqual({ from: 'ask', exit: 'no', to: 'merge_3' });
    expect(behind.drawing.nodes[3].y).toBe(190);

    const into = g.added(d, catalog, 'merge', null, d.edges[1]);
    expect(into.drawing.edges).toEqual([d.edges[0], { from: 'ask', exit: 'yes', to: 'merge_3' }, { from: 'merge_3', exit: 'next', to: 'mail' }]);
    expect(g.added(d, catalog, 'finish', null, d.edges[1]).drawing.edges).toHaveLength(2);

    const last = g.added(d, catalog, 'merge', null, null);
    expect(last.drawing.edges).toContainEqual({ from: 'mail', exit: 'next', to: 'merge_3' });
    const ended = drawing({ nodes: [step('start', 'start'), step('finish_2', 'finish')], edges: [] });
    const loose = g.added(ended, catalog, 'finish', null, null);
    expect(loose).toMatchObject({ id: 'finish_3', drawing: { edges: [] } });
  });

  it('close the gap a removed step leaves when there is one way on', () => {
    expect(g.removed(d, 'ask').edges).toEqual([{ from: 'start', exit: 'next', to: 'mail' }]);
    expect(g.removed(d, 'mail').edges).toEqual([d.edges[0]]);
  });

  it('copy a step next to itself', () => {
    const made = g.copied(d, d.nodes[2]);
    expect(made.drawing.nodes[3]).toMatchObject({ id: 'send_message_3', title: 'Tell sales', x: 630, y: 190 });
    expect(made.drawing.nodes[3].config).not.toBe(d.nodes[2].config);
  });

  it('tidy up in columns, also what is not connected', () => {
    const tidy = g.tidied({ ...d, nodes: [...d.nodes, step('b', 'merge')], edges: [...d.edges, { from: 'mail', exit: 'next', to: 'ask' }] });
    expect(tidy.nodes.map((n) => n.x)).toEqual([60, 600, 330, 60]);
    expect(tidy.nodes[3].y).toBe(210);
  });
});

describe('history', () => {
  it('goes back and forth, and takes typing in one field as one step', () => {
    const [a, b, c] = [drawing(), drawing(), drawing()];
    let h = g.opened(d);
    expect(g.undone(h)).toBe(h);
    expect(g.redone(h)).toBe(h);
    expect(g.recorded(h, d)).toBe(h);
    h = g.recorded(g.recorded(g.recorded(h, a, 'title'), b, 'title'), c);
    expect(h.past).toEqual([d, b]);
    h = g.undone(g.undone(h));
    expect(h.now).toBe(d);
    expect(g.redone(h).now).toBe(b);
    expect(g.recorded(h, a).future).toEqual([]);
  });
});
