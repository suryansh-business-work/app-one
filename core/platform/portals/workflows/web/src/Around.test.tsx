import { renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it } from 'vitest';
import type { Drawing } from './api.ts';
import { Around, eventsOf } from './Around.tsx';
import { catalog, drawing, fill, pick } from './fixtures.ts';

function show(start: Partial<Drawing> = {}, disabled = false) {
  const seen = { now: drawing(start), fields: [] as string[] };
  function Page() {
    const [d, setD] = useState(seen.now);
    return <Around drawing={d} catalog={catalog} disabled={disabled} onChange={(patch, field) => { seen.now = { ...d, ...patch }; seen.fields.push(field); setD(seen.now); }} />;
  }
  renderPage(<Page />);
  return seen;
}

it('knows every event once, in order', () => {
  const all = eventsOf(catalog);
  expect(all).toContain('shop.orders.created');
  expect(all.filter((e) => e === 'crm.leads.created')).toHaveLength(1);
  expect(all).toEqual([...all].sort());
});

it('sets who starts it and on which events', async () => {
  const seen = show();
  await pick('By hand', 'Nobody runs it by hand');
  await userEvent.click(screen.getByRole('button', { name: 'Start on an event' }));
  fill('Event 1', 'crm.leads.created');
  expect(screen.queryByRole('combobox', { name: 'Match 1' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Add a rule' }));
  await userEvent.click(screen.getByRole('button', { name: 'Add a rule' }));
  fill('Field 1', 'budget');
  await pick('Match 1', 'Any rule');
  await userEvent.click(screen.getByRole('checkbox', { name: 'Only once per record' }));
  expect(seen.now.starts).toEqual({
    byHand: 'nobody',
    events: [{ event: 'crm.leads.created', match: 'any', once: true, rules: [{ left: 'budget', op: 'equals', right: '' }, { left: '', op: 'equals', right: '' }] }],
  });
  expect(seen.fields).toContain('byHand');
});

it('sets what a run asks for', async () => {
  const seen = show({ inputs: [] });
  await userEvent.click(screen.getByRole('button', { name: 'Add an input' }));
  fill('Label 1', 'Size');
  fill('Key 1', 'size');
  await pick('Type 1', 'One of a list');
  fill('Choices 1', 'S\nM');
  fill('Default 1', 'M');
  await userEvent.click(screen.getByRole('checkbox', { name: 'Needed' }));
  expect(seen.now.inputs).toEqual([{ key: 'size', label: 'Size', kind: 'select', required: true, default: 'M', options: ['S', 'M'], help: '' }]);
});

it('sets limits, and what happens when they are reached', async () => {
  const seen = show();
  expect(screen.queryByRole('combobox', { name: 'When that many run already' })).not.toBeInTheDocument();
  fill('Runs at the same time', '2');
  await pick('When that many run already', 'Do not start');
  expect(seen.now.limits).toMatchObject({ atOnce: 2, whenBusy: 'skip' });
});

it('cannot be changed by others', () => {
  show({ starts: { byHand: '', events: [{ event: 'a.b.created', match: '', rules: [{ left: 'x', op: 'equals', right: 1 }, { left: 'y', op: 'equals', right: 1 }], once: false }] } }, true);
  expect(screen.getByRole('combobox', { name: 'By hand' })).toHaveTextContent('Everyone may run it');
  expect(screen.getByRole('combobox', { name: 'Match 1' })).toHaveTextContent('Every rule');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
