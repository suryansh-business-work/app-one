import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, record, renderPage } from '../testing.tsx';
import { definition } from '../test/fixtures.ts';
import type { Module } from '../types.ts';
import { ModuleSection } from './ModuleSection.tsx';

const deals = definition.modules[0]!;
const locked: Module = { ...deals, writes: 'extension' };
const page = { items: [record({ name: 'Acme', stage: 'new' })], total: 1, page: 1, pageSize: 25 };

describe('ModuleSection for a module written by its extension', () => {
  it('shows records read-only: no New, no Delete, no Save', async () => {
    mockApi({ 'GET /api/o/acme/m/deals': page });
    renderPage(<ModuleSection module={locked} title="Deals" />);
    await userEvent.click(await screen.findByText('Acme'));
    expect(screen.queryByRole('button', { name: /New deal/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete deal' })).not.toBeInTheDocument();
    expect(await screen.findByText(/change only through this portal/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('creates through the extension route when one is given', async () => {
    const api = mockApi({
      'GET /api/o/acme/m/deals': page,
      'POST /api/o/acme/deals/new': { status: 201, body: record({ name: 'Fresh', stage: 'new' }, { id: 'r2' }) },
    });
    renderPage(<ModuleSection module={locked} title="Deals" createUrl="/api/o/acme/deals/new" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'New deal' }));
    await user.type(screen.getByRole('textbox', { name: /^Name/ }), 'Fresh');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved “Fresh”.')).toBeInTheDocument();
    expect(api.to('POST /api/o/acme/deals/new')).toHaveLength(1);
    expect(api.to('POST /api/o/acme/m/deals')).toHaveLength(0);
  });
});
