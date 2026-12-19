import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { Input } from './api.ts';
import { API, fill, pick, run } from './fixtures.ts';
import { RunDialog } from './Inputs.tsx';

const input = (key: string, kind: string, over: Partial<Input> = {}): Input => ({ key, label: '', kind, required: false, default: null, options: [], help: '', ...over });
const RUN = `POST ${API}/flows/w1/run`;

it('asks for every kind of value and starts the run', async () => {
  const api = mockApi({ [RUN]: run('r9') });
  const onStarted = vi.fn();
  const inputs = [
    input('name', 'text', { label: 'Name', default: 'Asha' }), input('note', 'longtext'), input('size', 'select', { options: ['S', 'M'] }), input('day', 'date'),
    input('urgent', 'boolean'), input('vip', 'boolean', { default: 'true' }),
  ];
  renderPage(<RunDialog org="acme" flow={{ id: 'w1', name: 'Lead triage', inputs }} test={false} onClose={vi.fn()} onStarted={onStarted} />);
  expect(screen.getByLabelText('Name')).toHaveValue('Asha');
  expect(screen.getByRole('switch', { name: 'vip' })).toBeChecked();
  fill('note', 'Call back');
  fill('day', '2026-12-24');
  await pick('size', 'M');
  await userEvent.click(screen.getByRole('switch', { name: 'urgent' }));
  await userEvent.click(screen.getByRole('button', { name: 'Run' }));
  await vi.waitFor(() => expect(onStarted).toHaveBeenCalledWith(expect.objectContaining({ id: 'r9' })));
  expect(api.to(RUN)[0].body).toEqual({ inputs: { name: 'Asha', note: 'Call back', day: '2026-12-24', size: 'M', urgent: true, vip: true }, test: false });
});

it('shows what is wrong under the field', async () => {
  const api = mockApi({ [RUN]: { status: 422, body: { error: 'Check the values.', fields: { amount: 'Give a number.' } } } });
  renderPage(<RunDialog org="acme" flow={{ id: 'w1', name: 'Lead triage', inputs: [input('amount', 'number', { required: true })] }} test onClose={vi.fn()} onStarted={vi.fn()} />);
  expect(screen.getByText(/Nothing is sent/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Test' }));
  expect(await screen.findByText('This is needed.')).toBeInTheDocument();
  expect(api.to(RUN)).toHaveLength(0);
  fill(/amount/, '7');
  await userEvent.click(screen.getByRole('button', { name: 'Test' }));
  expect(await screen.findByText('Give a number.')).toBeInTheDocument();
});

it('can ask for nothing', () => {
  renderPage(<RunDialog org="acme" flow={{ id: 'w1', name: 'Lead triage', inputs: [] }} test onClose={vi.fn()} onStarted={vi.fn()} />);
  expect(screen.getByText('It asks for nothing.')).toBeInTheDocument();
});
