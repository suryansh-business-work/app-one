import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ColorModeProvider } from '../colorMode.tsx';
import { FilterBuilder, useLiveCount, type FilterBuilderProps } from './FilterBuilder.tsx';
import {
  FILTER_LIMITS, canAddGroup, canAddRule, cleanFilter, describeFilterTree, describeRule, emptyFilter, isRuleComplete, newRule,
  operatorDef, operatorsFor, ruleCount, type FilterFieldDef, type FilterTree,
} from './filterModel.ts';

const fields: FilterFieldDef[] = [
  { key: 'stage', label: 'Stage', kind: 'list', options: [{ value: 'new', label: 'New' }, { value: 'won', label: 'Won' }] },
  { key: 'city', label: 'City', kind: 'text' },
  { key: 'score', label: 'Score', kind: 'number' },
  { key: 'created', label: 'Created', kind: 'date' },
  { key: 'vip', label: 'VIP', kind: 'boolean' },
];

describe('filter model', () => {
  it('lists operators and makes new rules', () => {
    expect(operatorsFor('boolean').map((o) => o.op)).toEqual(['is_true', 'is_false']);
    expect(operatorDef('text', 'ne')?.label).toBe('is not');
    expect(operatorDef('number', 'contains')).toBeUndefined();
    expect(emptyFilter()).toEqual({ match: 'ALL', rules: [], groups: [] });
    expect(newRule(fields[2]!)).toEqual({ field: 'score', op: 'gte', value: null, values: null });
  });

  it('knows when a rule is complete', () => {
    expect(isRuleComplete({ field: 'nope', op: 'in' }, fields)).toBe(false);
    expect(isRuleComplete({ field: 'score', op: 'contains' }, fields)).toBe(false);
    expect(isRuleComplete({ field: 'vip', op: 'is_true' }, fields)).toBe(true);
    expect(isRuleComplete({ field: 'stage', op: 'in', values: [' ', 'new'] }, fields)).toBe(true);
    expect(isRuleComplete({ field: 'stage', op: 'in', values: null }, fields)).toBe(false);
    expect(isRuleComplete({ field: 'score', op: 'between', values: ['1', '2'] }, fields)).toBe(true);
    expect(isRuleComplete({ field: 'score', op: 'between', values: ['1'] }, fields)).toBe(false);
    expect(isRuleComplete({ field: 'score', op: 'between' }, fields)).toBe(false);
    expect(isRuleComplete({ field: 'created', op: 'last_days', value: '7' }, fields)).toBe(true);
    expect(isRuleComplete({ field: 'created', op: 'last_days', value: '0' }, fields)).toBe(false);
    expect(isRuleComplete({ field: 'city', op: 'contains', value: 'Pune' }, fields)).toBe(true);
    expect(isRuleComplete({ field: 'city', op: 'contains', value: null }, fields)).toBe(false);
  });

  it('cleans a filter for sending', () => {
    expect(cleanFilter(null, fields)).toBeNull();
    expect(cleanFilter({ match: 'ALL', rules: [{ field: 'city', op: 'contains', value: ' ' }], groups: [{ match: 'ANY', rules: [] }] }, fields)).toBeNull();
    const many = Array.from({ length: 120 }, (_, i) => ` v${i} `);
    const clean = cleanFilter({
      match: 'ANY',
      rules: [{ field: 'city', op: 'contains', value: ' Pune ' }, { field: 'stage', op: 'in', values: many }, { field: 'vip', op: 'is_true' }],
      groups: [{ match: 'ALL', rules: [{ field: 'score', op: 'gte', value: '5' }] }, { match: 'ALL', rules: [{ field: 'score', op: 'gte', value: '' }] }],
    }, fields)!;
    expect(clean.rules[0]).toEqual({ field: 'city', op: 'contains', value: 'Pune', values: [] });
    expect(clean.rules[1]!.values).toHaveLength(FILTER_LIMITS.values);
    expect(clean.rules[1]!.values![0]).toBe('v0');
    expect(clean.rules[2]).toEqual({ field: 'vip', op: 'is_true', value: null, values: [] });
    expect(clean.groups).toEqual([{ match: 'ALL', rules: [{ field: 'score', op: 'gte', value: '5', values: [] }] }]);
    expect(cleanFilter({ match: 'ALL', rules: [], groups: [{ match: 'ALL', rules: [{ field: 'vip', op: 'is_false' }] }] }, fields)?.rules).toEqual([]);
  });

  it('counts rules and knows the limits', () => {
    const tree: FilterTree = { match: 'ALL', rules: [{ field: 'vip', op: 'is_true' }], groups: [{ match: 'ANY', rules: [{ field: 'vip', op: 'is_false' }] }] };
    expect(ruleCount(tree)).toBe(2);
    expect(canAddRule(tree)).toBe(true);
    expect(canAddGroup(tree)).toBe(true);
    expect(canAddGroup({ ...tree, groups: Array.from({ length: 5 }, () => ({ match: 'ANY' as const, rules: [] })) })).toBe(false);
    expect(canAddRule({ ...tree, rules: Array.from({ length: 20 }, () => ({ field: 'vip', op: 'is_true' as const })) })).toBe(false);
  });

  it('puts rules and filters in words', () => {
    expect(describeRule({ field: 'nope', op: 'in' }, fields)).toBe('nope');
    expect(describeRule({ field: 'vip', op: 'is_true' }, fields)).toBe('VIP is yes');
    expect(describeRule({ field: 'stage', op: 'in', values: ['new', 'lost'] }, fields)).toBe('Stage is any of New, lost');
    expect(describeRule({ field: 'city', op: 'not_in', values: null }, fields)).toBe('City is none of ');
    expect(describeRule({ field: 'score', op: 'between', values: ['1', '9'] }, fields)).toBe('Score between 1 and 9');
    expect(describeRule({ field: 'score', op: 'between' }, fields)).toBe('Score between … and …');
    expect(describeRule({ field: 'created', op: 'last_days', value: '7' }, fields)).toBe('Created in the last 7 days');
    expect(describeRule({ field: 'created', op: 'older_days' }, fields)).toBe('Created more than … days ago');
    expect(describeRule({ field: 'stage', op: 'eq', value: 'won' }, fields)).toBe('Stage equals Won');
    expect(describeRule({ field: 'score', op: 'contains', value: null }, fields)).toBe('Score contains ');
    expect(describeFilterTree(null, fields)).toBe('Everyone');
    expect(describeFilterTree(emptyFilter(), fields)).toBe('Everyone');
    expect(describeFilterTree({
      match: 'ANY',
      rules: [{ field: 'vip', op: 'is_true' }, { field: 'vip', op: 'is_false' }],
      groups: [{ match: 'ALL', rules: [{ field: 'vip', op: 'is_true' }, { field: 'city', op: 'contains', value: 'Pune' }] }, { match: 'ANY', rules: [] }],
    }, fields)).toBe('VIP is yes or VIP is no or (VIP is yes and City contains Pune)');
  });
});

function Builder({ initial = null, onChange = () => {}, ...rest }: Readonly<Partial<FilterBuilderProps> & { initial?: FilterTree | null }>) {
  const [value, setValue] = useState<FilterTree | null>(initial);
  return (
    <ColorModeProvider initial="light">
      <FilterBuilder fields={fields} {...rest} value={value} onChange={(tree) => { onChange(tree); setValue(tree); }} />
      <button type="button" onClick={() => setValue({ match: 'ANY', rules: [{ field: 'vip', op: 'is_false' }], groups: [] })}>Load saved</button>
      <button type="button" onClick={() => setValue((current) => (current ? { ...current } : current))}>Same again</button>
    </ColorModeProvider>
  );
}

const pick = async (combo: HTMLElement, option: string | RegExp) => {
  await userEvent.click(combo);
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
const lastTree = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.at(-1)![0] as FilterTree;

describe('FilterBuilder', () => {
  it('starts with one rule on the first field and edits a list and a text rule', async () => {
    const onChange = vi.fn();
    render(<Builder onChange={onChange} />);
    const rule = () => screen.getAllByRole('group', { name: /^Rule on/ })[0]!;
    expect(rule()).toHaveAccessibleName('Rule on Stage');

    await pick(within(rule()).getByRole('combobox', { name: 'Values' }), 'Won');
    expect(within(rule()).getByText('Won')).toBeInTheDocument();
    expect(lastTree(onChange).rules[0]).toMatchObject({ field: 'stage', op: 'in', values: ['won'] });

    await pick(within(rule()).getByRole('combobox', { name: 'Field' }), 'City');
    expect(lastTree(onChange).rules[0]).toMatchObject({ field: 'city', op: 'in', values: null });
    const values = within(rule()).getByRole('combobox', { name: 'Values' });
    expect(values).toHaveAttribute('placeholder', 'Type and press Enter');
    await userEvent.type(values, 'Pune{Enter}');
    expect(lastTree(onChange).rules[0]!.values).toEqual(['Pune']);
    await pick(within(rule()).getByRole('combobox', { name: 'Condition' }), 'is none of');
    expect(lastTree(onChange).rules[0]).toMatchObject({ op: 'not_in', values: ['Pune'] });
    await pick(within(rule()).getByRole('combobox', { name: 'Condition' }), 'contains');
    expect(lastTree(onChange).rules[0]).toMatchObject({ op: 'contains', values: null, value: null });
    fireEvent.change(within(rule()).getByRole('textbox', { name: 'Value' }), { target: { value: 'Pu' } });
    expect(lastTree(onChange).rules[0]!.value).toBe('Pu');
    await pick(within(rule()).getByRole('combobox', { name: 'Condition' }), 'is empty');
    expect(within(rule()).queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('edits a number rule between two values, then a yes/no rule', async () => {
    const onChange = vi.fn();
    render(<Builder onChange={onChange} />);
    const rule = () => screen.getAllByRole('group', { name: /^Rule on/ })[0]!;
    await pick(within(rule()).getByRole('combobox', { name: 'Field' }), 'Score');
    await pick(within(rule()).getByRole('combobox', { name: 'Condition' }), 'between');
    fireEvent.change(within(rule()).getByRole('spinbutton', { name: 'From' }), { target: { value: '10' } });
    fireEvent.change(within(rule()).getByRole('spinbutton', { name: 'To' }), { target: { value: '20' } });
    expect(lastTree(onChange).rules[0]!.values).toEqual(['10', '20']);

    await pick(within(rule()).getByRole('combobox', { name: 'Field' }), 'VIP');
    expect(within(rule()).queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('edits a date rule in days, on or after a day and between two days', async () => {
    const onChange = vi.fn();
    render(<Builder onChange={onChange} />);
    const rule = () => screen.getAllByRole('group', { name: /^Rule on/ })[0]!;
    await pick(within(rule()).getByRole('combobox', { name: 'Field' }), 'Created');
    fireEvent.change(within(rule()).getByRole('spinbutton', { name: 'Days' }), { target: { value: '30' } });
    expect(lastTree(onChange).rules[0]).toMatchObject({ op: 'last_days', value: '30' });
    await pick(within(rule()).getByRole('combobox', { name: 'Condition' }), 'on or after');
    expect(rule().querySelector('input[type="date"]')).not.toBeNull();
    await pick(within(rule()).getByRole('combobox', { name: 'Condition' }), 'between');
    expect(rule().querySelectorAll('input[type="date"]')).toHaveLength(2);
  });

  it('switches ALL and ANY, adds and removes rules and groups, and clears', async () => {
    const onChange = vi.fn();
    render(<Builder onChange={onChange} countLabel={(n) => `${n} leads match`} count={12} />);
    expect(screen.getByText('12 leads match')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Any rule (OR)' }));
    expect(lastTree(onChange).match).toBe('ANY');
    const calls = onChange.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Any rule (OR)' }));
    expect(onChange.mock.calls.length).toBe(calls);

    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    expect(lastTree(onChange).rules).toHaveLength(2);
    await userEvent.click(screen.getAllByRole('button', { name: 'Remove rule on Stage' })[1]!);
    await userEvent.click(screen.getByRole('button', { name: 'Remove rule on Stage' }));
    expect(screen.getByText('No rules yet.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Add group' }));
    expect(lastTree(onChange).groups).toEqual([{ match: 'ANY', rules: [{ field: 'stage', op: 'in', value: null, values: null }] }]);
    const group = screen.getByRole('group', { name: 'Group 1 matches' });
    await userEvent.click(within(group).getByRole('button', { name: 'All rules (AND)' }));
    expect(lastTree(onChange).groups[0]!.match).toBe('ALL');
    await userEvent.click(screen.getAllByRole('button', { name: 'Add rule' })[1]!);
    expect(lastTree(onChange).groups[0]!.rules).toHaveLength(2);
    await pick(screen.getAllByRole('combobox', { name: 'Field' })[0]!, 'VIP');
    expect(lastTree(onChange).groups[0]!.rules[0]!.field).toBe('vip');
    await userEvent.click(screen.getByRole('button', { name: 'Remove group 1' }));
    expect(lastTree(onChange).groups).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(lastTree(onChange)).toEqual({ match: 'ALL', rules: [{ field: 'stage', op: 'in', value: null, values: null }], groups: [] });
  });

  it('takes a filter set from outside and shows old operators', async () => {
    const saved: FilterTree = {
      match: 'ALL',
      rules: [{ field: 'city', op: 'eq', value: 'Pune' }, { field: 'score', op: 'contains', value: 'x' }, { field: 'gone', op: 'in', values: ['a'] }],
      groups: [{ match: 'ANY', rules: [{ field: 'vip', op: 'is_true' }] }],
    };
    const onChange = vi.fn();
    render(<Builder initial={saved} onChange={onChange} />);
    expect(screen.getAllByRole('group', { name: /^Rule on/ }).map((g) => g.getAttribute('aria-label'))).toEqual(['Rule on City', 'Rule on Score', 'Rule on Stage', 'Rule on VIP']);
    expect(screen.getAllByRole('combobox', { name: 'Condition' })[0]).toHaveTextContent('equals');
    expect(screen.getByRole('textbox', { name: 'Value' })).toHaveValue('Pune');
    expect(screen.getByRole('spinbutton', { name: 'Value' })).toHaveValue(null);
    await pick(screen.getAllByRole('combobox', { name: 'Condition' })[1]!, 'at least');
    expect(lastTree(onChange).rules[1]).toMatchObject({ op: 'gte', value: null });

    await userEvent.click(screen.getByRole('button', { name: 'Same again' }));
    expect(screen.getAllByRole('group', { name: /^Rule on/ })).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', { name: 'Load saved' }));
    expect(screen.getAllByRole('group', { name: /^Rule on/ }).map((g) => g.getAttribute('aria-label'))).toEqual(['Rule on VIP']);
    expect(screen.getByRole('button', { name: 'Any rule (OR)' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('stops at the rule limit and can be disabled', () => {
    const full: FilterTree = { match: 'ALL', rules: Array.from({ length: 20 }, () => ({ field: 'vip', op: 'is_true' as const })), groups: [] };
    const view = render(<Builder initial={full} />);
    expect(screen.getByText('At most 20 rules and 5 groups.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add rule' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add group' })).toBeDisabled();
    view.unmount();
    render(<Builder disabled />);
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove rule on Stage' })).toBeDisabled();
  });

  it('copes with no fields', async () => {
    const onChange = vi.fn();
    const view = render(<ColorModeProvider initial="light"><FilterBuilder fields={[]} value={{ match: 'ALL', rules: [{ field: 'x', op: 'in' }], groups: [] }} onChange={onChange} /></ColorModeProvider>);
    expect(screen.queryByRole('group', { name: /^Rule on/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add group' }));
    expect(onChange).not.toHaveBeenCalled();
    view.unmount();
    render(<ColorModeProvider initial="light"><FilterBuilder fields={[]} value={null} onChange={onChange} /></ColorModeProvider>);
    expect(screen.getByText('No rules yet.')).toBeInTheDocument();
  });

  it('shows the count, counting and a failed count', () => {
    const view = render(<Builder count={1240} />);
    expect(screen.getByText(`${(1240).toLocaleString()} match`)).toBeInTheDocument();
    view.unmount();
    const counting = render(<Builder count={5} counting />);
    expect(screen.getByLabelText('Counting')).toBeInTheDocument();
    expect(screen.queryByText('5 match')).not.toBeInTheDocument();
    counting.unmount();
    render(<Builder countError={new Error('Timed out')} />);
    expect(screen.getByText('Could not count: Timed out')).toBeInTheDocument();
  });
});

describe('useLiveCount', () => {
  const complete: FilterTree = { match: 'ALL', rules: [{ field: 'vip', op: 'is_true' }], groups: [] };
  const other: FilterTree = { match: 'ALL', rules: [{ field: 'vip', op: 'is_false' }], groups: [] };

  it('counts a finished filter after a pause, and nothing for an unfinished one', async () => {
    const count = vi.fn(async (filter: FilterTree) => (filter.rules[0]!.op === 'is_true' ? 7 : 3));
    const { result, rerender } = renderHook(({ filter }) => useLiveCount(filter, fields, count, 10), { initialProps: { filter: null as FilterTree | null } });
    expect(result.current).toEqual({ count: null, counting: false, error: null });
    rerender({ filter: complete });
    expect(result.current.counting).toBe(true);
    await waitFor(() => expect(result.current.count).toBe(7));
    expect(count).toHaveBeenCalledTimes(1);
  });

  it('reports a failed count and ignores one that was replaced', async () => {
    const count = vi.fn((filter: FilterTree, signal: AbortSignal) => new Promise<number>((resolve, reject) => {
      if (filter.rules[0]!.op === 'is_false') reject(new Error('Count failed'));
      signal.addEventListener('abort', () => reject(new Error('aborted')));
    }));
    const { result, rerender } = renderHook(({ filter }) => useLiveCount(filter, fields, count, 10), { initialProps: { filter: complete } });
    await waitFor(() => expect(count).toHaveBeenCalledTimes(1));
    rerender({ filter: other });
    await waitFor(() => expect(result.current.error?.message).toBe('Count failed'));
    expect(result.current.count).toBeNull();
  });

  it('waits half a second by default', async () => {
    const { result } = renderHook(() => useLiveCount(null, fields, async () => 1));
    expect(result.current.count).toBeNull();
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  });
});
