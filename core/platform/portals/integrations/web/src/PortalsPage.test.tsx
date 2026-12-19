import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PortalsPage } from './PortalsPage.tsx';
import type { PortalUse, SlotUse } from './types.ts';

const REGISTRY = 'GET /api/integrations/providers';
const LIST = 'GET /api/o/acme/connections';
const MAP = 'GET /api/o/acme/portals';
const ASSIGN = 'PUT /api/o/acme/portals';

const connections = [
  { id: 'a', name: 'Ops mail', slot: 'email', isDefault: true, active: true },
  { id: 'b', name: 'Sales mail', slot: 'email', isDefault: false, active: true },
  { id: 'c', name: 'Old mail', slot: 'email', isDefault: false, active: false },
  { id: 'd', name: 'Texts', slot: 'sms', isDefault: false, active: true },
];
const use = (s: Partial<SlotUse> & { slot: string }): SlotUse => ({ connection: null, name: '', kept: false, problem: null, ...s });
const portals: PortalUse[] = [
  { id: 'crm', name: 'CRM', slots: [use({ slot: 'email', connection: 'b', name: 'Sales mail', kept: true }), use({ slot: 'sms', problem: 'No default is chosen.' })] },
  { id: 'hr', name: 'HR', slots: [use({ slot: 'email', connection: 'a', name: 'Ops mail' }), use({ slot: 'odd', connection: 'x', name: 'Other' })] },
];

function routes(extra: Record<string, unknown> = {}) {
  return mockApi({
    [REGISTRY]: { slots: [{ id: 'email', name: 'Email', summary: '' }, { id: 'sms', name: 'SMS', summary: '' }], groups: [], providers: [] },
    [LIST]: { connections, canManage: true },
    [MAP]: { portals, canManage: true },
    ...extra,
  });
}
const card = (name: string) => within(screen.getByRole('region', { name }));

describe('By portal', () => {
  it('shows what each portal sends through and why something would not go out', async () => {
    routes();
    renderPage(<PortalsPage title="By portal" />);
    expect(screen.getByLabelText('Loading')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'By portal' })).toBeInTheDocument();
    expect(card('CRM').getByRole('combobox', { name: 'Email' })).toHaveTextContent('Sales mail');
    expect(card('CRM').getByRole('combobox', { name: 'SMS' })).toHaveTextContent('No default');
    expect(card('CRM').getByText('No default is chosen.')).toBeInTheDocument();
    expect(card('HR').getByRole('combobox', { name: 'Email' })).toHaveTextContent('Default (Ops mail)');
    expect(card('HR').getByRole('combobox', { name: 'odd' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Find a portal'), 'cr');
    expect(screen.queryByRole('region', { name: 'HR' })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Find a portal'), 'x');
    expect(screen.getByText('No such portal.')).toBeInTheDocument();
  });

  it('gives a portal another connection, and the default again', async () => {
    const api = routes({ [ASSIGN]: { portals: [] } });
    renderPage(<PortalsPage title="By portal" />);
    await screen.findByRole('heading', { name: 'By portal' });
    await userEvent.click(card('HR').getByRole('combobox', { name: 'Email' }));
    expect(screen.getByRole('option', { name: 'Old mail (off)' })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(screen.getByRole('option', { name: 'Sales mail' }));
    expect(await screen.findByText('HR: Email goes through Sales mail.')).toBeInTheDocument();
    expect(api.to(ASSIGN)[0]?.body).toEqual({ portal: 'hr', slot: 'email', connection: 'b' });
    await vi.waitFor(() => expect(api.to(MAP)).toHaveLength(2));
    await userEvent.click(card('CRM').getByRole('combobox', { name: 'Email' }));
    await userEvent.click(screen.getByRole('option', { name: 'Default (Ops mail)' }));
    expect(await screen.findByText('CRM: Email goes through the default.')).toBeInTheDocument();
    api.set(ASSIGN, { status: 409, body: { error: 'Somebody changed it. Try again.' } });
    await userEvent.click(card('HR').getByRole('combobox', { name: 'Email' }));
    await userEvent.click(screen.getByRole('option', { name: 'Sales mail' }));
    const said = await screen.findByText('Somebody changed it. Try again.');
    await userEvent.click(within(said.closest<HTMLElement>('.MuiAlert-root')!).getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Somebody changed it. Try again.')).not.toBeInTheDocument();
  });

  it('only shows it to people who cannot change it', async () => {
    routes({ [MAP]: { portals, canManage: false } });
    renderPage(<PortalsPage title="By portal" />);
    expect(await screen.findByText('Sales mail')).toBeInTheDocument();
    expect(card('CRM').getByText('Nothing')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('says when nothing is connected, and why it could not be read', async () => {
    const api = routes({ [MAP]: { portals: [{ id: 'crm', name: 'CRM', slots: [] }], canManage: true } });
    const { unmount } = renderPage(<PortalsPage title="By portal" />);
    expect(await screen.findByText(/Nothing is connected yet/)).toBeInTheDocument();
    unmount();
    api.set(MAP, { status: 500, body: { error: 'Try later.' } });
    renderPage(<PortalsPage title="By portal" />);
    expect(await screen.findByText('Try later.')).toBeInTheDocument();
  });
});
