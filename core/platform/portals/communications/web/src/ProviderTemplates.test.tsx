import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ProviderTemplate } from './deskApi.ts';
import { API, definition, member } from './fixtures.ts';
import { ProviderTemplates } from './ProviderTemplates.tsx';

const PATH = `GET ${API}/whatsapp/catalogue`;
const template = (id: string, name: string, more: Partial<ProviderTemplate> = {}): ProviderTemplate => ({
  id, name, language: 'en', category: 'utility', status: 'approved', reason: '', header: 'text', headerText: 'Your order', body: 'Hi {{1}}, order {{2}} left.', footer: 'Acme',
  buttons: [{ text: 'Track', kind: 'url', value: 'https://acme.com/t' }], variables: ['1', '2'], connection: 'Main number', provider: 'meta', updatedAt: '2026-12-10T10:00:00Z', ...more,
});
const items = [
  template('a', 'order_update'),
  template('b', 'sale', { status: 'rejected', reason: 'Too promotional', header: '', buttons: [], variables: [], connection: '' }),
  template('c', 'old', { status: 'archived', reason: 'Moved' }),
];
const open = () => renderPage(<ProviderTemplates title="Provider templates" />, { definition, session: member });

describe('Provider templates', () => {
  it('shows each template with its approval, and starts a message from an approved one', async () => {
    mockApi({ [PATH]: { items, counts: { approved: 1, rejected: 1, other: 1 } } });
    open();
    expect(await screen.findByRole('heading', { name: 'order_update' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'All (3)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Waiting (0)' })).toBeInTheDocument();
    expect(screen.getAllByRole('figure')[0]).toHaveTextContent('Your orderHi {{1}}, order {{2}} left.AcmeTrack');
    expect(screen.getByText('Too promotional')).toBeInTheDocument();
    expect(screen.getByText('Moved')).toBeInTheDocument();
    expect(screen.getByText('en · Utility · meta')).toBeInTheDocument();
    expect(screen.getByText(/^Needs no values · Changed/)).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: /^Write with/ });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/o/acme/compose?approved=a');
  });

  it('narrows by approval and by words', async () => {
    const api = mockApi({ [PATH]: { items: [], counts: {} } });
    open();
    expect(await screen.findByText(/^No templates yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Rejected (0)' }));
    await waitFor(() => expect(api.to(PATH).at(-1)!.query.get('status')).toBe('rejected'));
    expect(screen.getByText('No template matches.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'All (0)' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search in name and text' }), 'sale');
    await waitFor(() => expect(api.to(PATH).at(-1)!.query.get('q')).toBe('sale'));
    expect(screen.getByText('No template matches.')).toBeInTheDocument();
  });

  it('says when they do not load', async () => {
    const api = mockApi({ [PATH]: { status: 500, body: { error: 'The database is not answering.' } } });
    open();
    expect(await screen.findByText('The database is not answering.')).toBeInTheDocument();
    api.set(PATH, { items, counts: {} });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'sale' })).toBeInTheDocument();
  });
});
