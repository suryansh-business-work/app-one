import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EmailSettings } from './EmailSettings.tsx';
import { CRM, definition, M, owner, pick } from './fixtures.ts';

// The editors are long forms; typing into them takes a few seconds with coverage on.
vi.setConfig({ testTimeout: 30_000 });

const offline = () => {
  throw 'offline';
};
const failed = { status: 500, body: { error: 'Something went wrong on our side. Try again.' } };

describe('Email settings page', () => {
  const settings = { settings: { fromName: 'Acme', replyTo: '', signature: '', footer: '' }, revision: 1, variables: ['first_name'], canManage: true };
  const templates = { items: [record({ name: 'Intro', subject: 'Hi', body: 'Hello' }, { id: 't1' })], total: 1 };

  it('shows a failed load', async () => {
    mockApi({ [`GET ${CRM}/settings/email`]: failed, [`GET ${M}/email-templates`]: templates });
    renderPage(<EmailSettings title="Email" />, { session: owner, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });

  it('shows why saving failed', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/email`]: settings, [`GET ${M}/email-templates`]: templates, [`PUT ${CRM}/settings/email`]: { status: 409, body: { error: 'Someone else saved first.' } } });
    renderPage(<EmailSettings title="Email" />, { session: owner, definition });
    await userEvent.type(await screen.findByLabelText('Footer'), 'Acme, Pune');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Someone else saved first.')).toBeInTheDocument();
    api.set(`PUT ${CRM}/settings/email`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saving failed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Saving failed')).not.toBeInTheDocument();
  });

  it('previews a template, shows why a preview failed, and clears it', async () => {
    const api = mockApi({
      [`GET ${CRM}/settings/email`]: settings,
      [`GET ${M}/email-templates`]: templates,
      [`POST ${CRM}/templates/render`]: { status: 422, body: { error: 'The template has an unclosed placeholder.' } },
    });
    renderPage(<EmailSettings title="Email" />, { session: owner, definition });
    await screen.findByLabelText('Sender name');
    await pick('Template', 'Intro');
    expect(await screen.findByText('The template has an unclosed placeholder.')).toBeInTheDocument();
    api.set(`POST ${CRM}/templates/render`, offline);
    await pick('Template', 'Pick a template');
    await pick('Template', 'Intro');
    expect(await screen.findByText('The preview failed')).toBeInTheDocument();
    api.set(`POST ${CRM}/templates/render`, { subject: 'Hi Asha', body: 'Hello', placeholders: [], unknown: [], variables: {} });
    await pick('Template', 'Pick a template');
    await pick('Template', 'Intro');
    const preview = await screen.findByLabelText('Email preview');
    expect(within(preview).getByText('Hi Asha')).toBeInTheDocument();
    expect(screen.queryByText(/Unknown placeholders/)).not.toBeInTheDocument();
    expect((api.to(`POST ${CRM}/templates/render`).at(-1)?.body as { values: Record<string, string> }).values.sender_name).toBe('Acme');
    await pick('Template', 'Pick a template');
    expect(screen.queryByLabelText('Email preview')).not.toBeInTheDocument();
  });

  it('offers no templates when they cannot load', async () => {
    mockApi({ [`GET ${CRM}/settings/email`]: settings, [`GET ${M}/email-templates`]: failed });
    renderPage(<EmailSettings title="Email" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('combobox', { name: 'Template' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Pick a template']);
  });
});
