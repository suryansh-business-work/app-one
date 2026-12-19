import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { EmailSettings } from './EmailSettings.tsx';
import { CRM, definition, M, member, owner, pick } from './fixtures.ts';

describe('Email settings', () => {
  const answer = (canManage: boolean) => ({ settings: { fromName: 'Acme', replyTo: '', signature: '', footer: '' }, revision: 1, variables: ['first_name', 'company'], canManage });
  const templates = { items: [record({ name: 'Intro', subject: 'Hi {{first_name}}', body: 'From {{ company }} {{oops}}' }, { id: 't1' })], total: 1 };

  it('checks the reply-to address and saves', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/email`]: answer(true), [`GET ${M}/email-templates`]: templates, [`PUT ${CRM}/settings/email`]: { settings: {}, revision: 2 } });
    renderPage(<EmailSettings title="Email" />, { session: owner, definition });
    await userEvent.type(await screen.findByLabelText('Reply-to email'), 'sales@');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Reply-to email'), 'acme.com');
    await userEvent.type(screen.getByLabelText('Signature'), 'Team Acme');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${CRM}/settings/email`)[0]?.body).toEqual({ fromName: 'Acme', replyTo: 'sales@acme.com', signature: 'Team Acme', footer: '', revision: 1 });
  });

  it('previews a template with sample values and flags unknown placeholders', async () => {
    const api = mockApi({
      [`GET ${CRM}/settings/email`]: answer(false),
      [`GET ${M}/email-templates`]: templates,
      [`POST ${CRM}/templates/render`]: { subject: 'Hi Asha', body: 'From Blue Cafe', placeholders: ['first_name', 'company', 'oops'], unknown: ['oops'], variables: {} },
    });
    renderPage(<EmailSettings title="Email" />, { session: member, definition });
    expect(await screen.findByText('Only owners and admins can change email settings.')).toBeInTheDocument();
    expect(screen.getByLabelText('Sender name')).toBeDisabled();
    await pick('Template', 'Intro');
    expect(await screen.findByText('Unknown placeholders: oops')).toBeInTheDocument();
    expect((api.to(`POST ${CRM}/templates/render`)[0]?.body as { values: Record<string, string> }).values.first_name).toBe('Asha');
  });
});
