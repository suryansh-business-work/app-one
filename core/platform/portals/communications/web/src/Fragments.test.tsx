import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { definition, M, member, page } from './fixtures.ts';
import { fragmentPreview, Fragments } from './Fragments.tsx';

const general = record({ name: 'General', key: 'general', header: '<header>Acme</header>', footer: '<footer>{{footer_note}}</footer>', active: true }, { id: 'f1', version: 2 });
const welcome = record({ name: 'welcome', channel: 'email', fragment: 'f1' }, { id: 't1' });
const routes = (fragments: unknown[] = [general]) => ({ [`GET ${M}/fragments`]: page(fragments), [`GET ${M}/templates`]: page([welcome]) });
const open = () => renderPage(<Fragments title="Fragments" />, { definition, session: member });

describe('Fragments', () => {
  it('shows which templates use a fragment and previews it', async () => {
    mockApi(routes());
    open();
    const list = await screen.findByRole('list', { name: 'Fragments' });
    expect(within(list).getByText('general · 1 templates')).toBeInTheDocument();
    await userEvent.click(within(list).getByText('General'));
    expect(screen.getByText('Used by 1 template: welcome')).toBeInTheDocument();
    expect(screen.getByTitle('Fragment preview').getAttribute('srcdoc')).toContain('<header>Acme</header>');
  });

  it('checks the key and saves the edit with its version', async () => {
    const api = mockApi({ ...routes(), [`PUT ${M}/fragments/f1`]: { ...general, version: 3 } });
    open();
    await userEvent.click(await screen.findByText('General'));
    const key = screen.getByLabelText(/Key/);
    await userEvent.clear(key);
    await userEvent.type(key, 'Main Header');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Use lowercase letters and digits, joined by - or _ (e.g. main-header)')).toBeInTheDocument();
    expect(api.to(`PUT ${M}/fragments/f1`)).toHaveLength(0);
    await userEvent.clear(key);
    await userEvent.type(key, 'main-header');
    await userEvent.click(screen.getByRole('switch', { name: 'Active' }));
    expect(screen.getByText('Switched off, its templates send without a header and footer.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`PUT ${M}/fragments/f1`)).toHaveLength(1));
    expect(api.to(`PUT ${M}/fragments/f1`)[0]?.body).toEqual({
      values: { name: 'General', key: 'main-header', header: '<header>Acme</header>', footer: '<footer>{{footer_note}}</footer>', description: '', active: false },
      version: 2,
    });
  });

  it('creates a fragment and says when there are none', async () => {
    const made = record({ name: 'Plain', key: 'plain', header: '', footer: '', active: true }, { id: 'f2' });
    const api = mockApi({ ...routes([]), [`POST ${M}/fragments`]: made });
    open();
    expect(await screen.findByText('No fragments yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New fragment' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Name/), 'Plain');
    await userEvent.type(within(dialog).getByLabelText(/Key/), 'plain');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((api.to(`POST ${M}/fragments`)[0]?.body as { values: Record<string, unknown> }).values).toMatchObject({ name: 'Plain', key: 'plain', active: true });
    expect(screen.getByText('No template uses this fragment yet.')).toBeInTheDocument();
  });

  it('fills the footer sentence in the preview', () => {
    expect(fragmentPreview('<h1>A</h1>', '<p>{{ footer_note }}</p>')).toContain('<p>You get this email because you have an account with us.</p>');
    expect(fragmentPreview('', '').startsWith('<p style')).toBe(true);
  });
});
