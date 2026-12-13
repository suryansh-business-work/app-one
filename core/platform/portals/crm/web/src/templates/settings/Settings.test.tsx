import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { definition, member, owner, pick } from '../../fixtures.ts';
import type { AiPrompt, Asset, EmailSettingsView, ThemeValues } from '../api.ts';
import { TemplatesPage } from '../TemplatesPage.tsx';
import { EmailTemplateSettings } from './EmailTemplateSettings.tsx';
import { promptProblem, PromptsPanel } from './PromptsPanel.tsx';
import { themeErrors, ThemePanel } from './ThemePanel.tsx';

vi.setConfig({ testTimeout: 30_000 });

// Uploads skip XMLHttpRequest in jsdom.
vi.mock('@dashapp/platform-ui', async (importOriginal) => {
  const real = await importOriginal<typeof import('@dashapp/platform-ui')>();
  return { ...real, uploadFile: vi.fn(async (_org: string, file: File) => ({ id: 'f9', name: file.name, mime: file.type, size: file.size })) };
});

const S = '/api/o/acme/crm/email-settings';

const theme: ThemeValues = {
  primaryColor: '#D10F49', accentColor: '#D10F49', headingColor: '#111827', textColor: '#374151', mutedColor: '#6B7280', backgroundColor: '#F3F4F6',
  cardColor: '#FFFFFF', panelColor: '#F9FAFB', borderColor: '#E5E7EB', darkBackgroundColor: '#0B0F19', darkCardColor: '#111827', darkHeadingColor: '#F9FAFB',
  darkTextColor: '#D1D5DB', darkPrimaryColor: '#F43F75', bodyFont: 'inter', headingFont: 'inter', baseFontSize: 15, contentPadding: 32, buttonRadius: 8,
  panelRadius: 12, colorMode: 'AUTO',
};

const asset = (over: Partial<Asset> = {}): Asset => ({
  id: 'a1', version: 1, kind: 'logo', name: 'Main logo', url: 'https://cdn.example/logo.png', fileId: null, mime: 'image/png', size: 1200, width: 300,
  height: 80, isEmailLogo: false, createdAt: '2026-10-01T10:00:00Z', createdBy: 'owner@acme.com', ...over,
});

const view = (over: Partial<EmailSettingsView> = {}): EmailSettingsView => ({
  theme, defaults: theme, isDefaultTheme: true, assets: [asset(), asset({ id: 'a2', kind: 'banner', name: 'Diwali banner', url: 'https://cdn.example/b.png' })],
  emailLogo: null, orgLogoUrl: null, maxAssets: 100,
  fonts: [{ key: 'inter', label: 'Inter', stack: 'Inter, sans-serif' }, { key: 'georgia', label: 'Georgia', stack: 'Georgia, serif' }],
  ranges: [
    { key: 'baseFontSize', label: 'Base font size', min: 13, max: 18 }, { key: 'contentPadding', label: 'Content padding', min: 16, max: 48 },
    { key: 'buttonRadius', label: 'Button radius', min: 0, max: 28 }, { key: 'panelRadius', label: 'Panel radius', min: 0, max: 28 },
  ],
  canManage: true, updatedBy: 'owner@acme.com', updatedAt: '2026-10-01T10:00:00Z', ...over,
});

const prompt = (over: Partial<AiPrompt> = {}): AiPrompt => ({
  key: 'crm.email_mjml.user', name: 'Request', description: 'The request', role: 'user', required: ['instruction'], placeholders: ['instruction', 'audience'],
  content: 'Write: {{instruction}} for {{audience}}', defaultContent: 'Write: {{instruction}}', isDefault: false, version: 3, updatedBy: null, updatedAt: null,
  maxLength: 8000, ...over,
});

const rendered = { html: '<p>Starter</p>', errors: [], detectedVariables: [] };

describe('settings helpers', () => {
  it('checks theme colours and ranges', () => {
    expect(themeErrors(theme, view())).toEqual({});
    const errors = themeErrors({ ...theme, primaryColor: 'red', darkCardColor: '#12', baseFontSize: 30, buttonRadius: 2.5 }, view());
    expect(errors).toEqual({
      primaryColor: 'Enter a hex colour like #D10F49', darkCardColor: 'Enter a hex colour like #D10F49',
      baseFontSize: 'Use a whole number from 13 to 18', buttonRadius: 'Use a whole number from 0 to 28',
    });
  });

  it('checks a prompt', () => {
    const p = { required: ['instruction'], maxLength: 20 };
    expect(promptProblem('  ', p)).toBe('The prompt cannot be empty');
    expect(promptProblem('x'.repeat(21), p)).toBe('Keep the prompt under 20 characters');
    expect(promptProblem('Write it', p)).toBe('Keep {{instruction}} in the prompt; the CRM fills them in.');
    expect(promptProblem('Do {{ instruction }}', p)).toBeNull();
  });
});

describe('Email settings page', () => {
  it('shows the tabs and the read-only note for members', async () => {
    mockApi({ [`GET ${S}`]: view({ canManage: false }) });
    renderPage(<EmailTemplateSettings title="Email" />, { session: member, definition, path: '/o/acme/email-settings' });
    expect(await screen.findByRole('heading', { name: 'Email settings' })).toBeInTheDocument();
    expect(screen.getByText('Only owners and admins can change the email settings.')).toBeInTheDocument();
    for (const name of [/Logos & Images/, /Theme Configuration/, /Prompt Injection/, /Sender/]) expect(screen.getByRole('tab', { name })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload' })).not.toBeInTheDocument();
    expect(screen.queryByText('Add an image by link')).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'The organization name (no logo uploaded)' })).toBeDisabled();
  });

  it('opens from the templates path and keeps the tab in the URL', async () => {
    mockApi({ [`GET ${S}`]: view(), [`POST ${S}/theme/preview`]: rendered });
    renderPage(<TemplatesPage title="Email templates" />, { session: owner, definition, path: '/o/acme/email-templates/settings?selectedtab=theme' });
    expect(await screen.findByRole('tab', { name: /Theme Configuration/, selected: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save theme' })).toBeInTheDocument();
  });

  it('shows a problem when the settings cannot load, and retries', async () => {
    const api = mockApi({ [`GET ${S}`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    renderPage(<EmailTemplateSettings title="Email" />, { session: owner, definition, path: '/o/acme/email-settings' });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
    api.set(`GET ${S}`, view());
    await userEvent.click(screen.getByRole('button', { name: /Try again|Retry/ }));
    expect(await screen.findByRole('tab', { name: /Logos & Images/ })).toBeInTheDocument();
  });
});

describe('Logos & Images', () => {
  const page = () => renderPage(<EmailTemplateSettings title="Email" />, { session: owner, definition, path: '/o/acme/email-settings' });

  it('picks the email logo and goes back to the organization logo', async () => {
    const api = mockApi({ [`GET ${S}`]: view({ orgLogoUrl: 'https://acme.example/logo.png' }), [`PUT ${S}/logo`]: null });
    page();
    await userEvent.click(await screen.findByRole('radio', { name: 'Main logo' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Main logo' })).toBeChecked());
    expect(api.to(`PUT ${S}/logo`)[0]?.body).toEqual({ id: 'a1' });
    await userEvent.click(screen.getByRole('radio', { name: 'Use the organization logo instead' }));
    await waitFor(() => expect(api.to(`PUT ${S}/logo`)).toHaveLength(2));
    expect(api.to(`PUT ${S}/logo`)[1]?.body).toEqual({ id: null });
  });

  it('adds an image by link and shows the server error', async () => {
    const api = mockApi({
      [`GET ${S}`]: view(),
      [`POST ${S}/assets`]: { status: 400, body: { error: 'Use an https link.', fields: {} } },
    });
    page();
    const add = await screen.findByRole('button', { name: 'Add' });
    expect(add).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Image link (https)'), 'http://x.example/a.png');
    await userEvent.click(add);
    expect(await screen.findByText('Use an https link.')).toBeInTheDocument();
    api.set(`POST ${S}/assets`, { added: [asset({ id: 'a3', kind: 'image', name: 'Team photo', url: 'https://x.example/a.png' })] });
    await pick('Shelf', 'Images');
    await userEvent.clear(screen.getByLabelText('Image link (https)'));
    await userEvent.type(screen.getByLabelText('Image link (https)'), 'https://x.example/a.png');
    await userEvent.type(screen.getByLabelText('Name'), 'Team photo');
    await userEvent.click(add);
    expect(await screen.findByRole('button', { name: 'Preview Team photo' })).toBeInTheDocument();
    expect(api.to(`POST ${S}/assets`)[1]?.body).toEqual({ items: [{ kind: 'image', url: 'https://x.example/a.png', name: 'Team photo' }] });
    expect(screen.getByLabelText('Image link (https)')).toHaveValue('');
  });

  it('uploads to the chosen shelf, renames, moves and deletes', async () => {
    const api = mockApi({
      [`GET ${S}`]: view(),
      [`POST ${S}/assets`]: { added: [] },
      [`PUT ${S}/assets/a2`]: asset({ id: 'a2', kind: 'banner', name: 'Festive banner', url: 'https://cdn.example/b.png' }),
      [`DELETE ${S}/assets/a1`]: null,
    });
    // jsdom loads no images, so the pixel size is skipped.
    const objectUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    Object.defineProperty(URL, 'createObjectURL', { value: undefined, configurable: true, writable: true });
    onTestFinished(() => { if (objectUrl) Object.defineProperty(URL, 'createObjectURL', objectUrl); });
    page();
    await screen.findByRole('button', { name: 'Upload' });
    await pick('Folder', 'Banners');
    const file = new File(['png'], 'hero.png', { type: 'image/png' });
    fireEvent.change(screen.getByTestId('image-upload'), { target: { files: [file] } });
    await waitFor(() => expect(api.to(`POST ${S}/assets`)).toHaveLength(1));
    expect(api.to(`POST ${S}/assets`)[0]?.body).toEqual({ items: [{ kind: 'banner', fileId: 'f9', name: 'hero' }] });
    await waitFor(() => expect(api.to(`GET ${S}`).length).toBeGreaterThanOrEqual(2));

    await userEvent.click(screen.getByRole('button', { name: 'Diwali banner actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    const rename = await screen.findByRole('dialog', { name: 'Rename image' });
    await userEvent.clear(within(rename).getByLabelText('Name'));
    await userEvent.type(within(rename).getByLabelText('Name'), 'Festive banner');
    await userEvent.click(within(rename).getByRole('button', { name: 'Rename' }));
    expect(await screen.findByRole('button', { name: 'Preview Festive banner' })).toBeInTheDocument();
    expect(api.to(`PUT ${S}/assets/a2`)[0]?.body).toEqual({ name: 'Festive banner' });

    await userEvent.click(screen.getByRole('button', { name: 'Festive banner actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Move to folder' }));
    const move = await screen.findByRole('dialog', { name: 'Move Festive banner' });
    await pick('Folder', 'Images', move);
    await userEvent.click(within(move).getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(api.to(`PUT ${S}/assets/a2`)).toHaveLength(2));
    expect(api.to(`PUT ${S}/assets/a2`)[1]?.body).toEqual({ kind: 'image' });

    await pick('Folder', 'All images');
    api.set(`PUT ${S}/assets/a1`, asset({ fileId: 'f9', url: 'https://crm.example/api/crm-email/acme/files/f9' }));
    await userEvent.click(screen.getByRole('button', { name: 'Main logo actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Replace' }));
    fireEvent.change(screen.getByTestId('image-replace'), { target: { files: [new File(['png'], 'new-logo.png', { type: 'image/png' })] } });
    await waitFor(() => expect(api.to(`PUT ${S}/assets/a1`)).toHaveLength(1));
    expect(api.to(`PUT ${S}/assets/a1`)[0]?.body).toEqual({ fileId: 'f9' });
    await userEvent.click(screen.getByRole('button', { name: 'Main logo actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: /Delete Main logo/ });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.to(`DELETE ${S}/assets/a1`)).toHaveLength(1));
  });
});

describe('Theme Configuration', () => {
  const page = (v: EmailSettingsView) => renderPage(<ThemePanel view={v} onSaved={vi.fn(async () => {})} />, { session: owner, definition });

  it('previews, validates and saves the theme', async () => {
    const api = mockApi({ [`POST ${S}/theme/preview`]: rendered, [`PUT ${S}/theme`]: { theme } });
    const onSaved = vi.fn(async () => {});
    renderPage(<ThemePanel view={view()} onSaved={onSaved} />, { session: owner, definition });
    await waitFor(() => expect(api.to(`POST ${S}/theme/preview`)).toHaveLength(1));
    const save = screen.getByRole('button', { name: 'Save theme' });
    expect(save).toBeDisabled();

    const primary = screen.getByRole('textbox', { name: 'Buttons & links' });
    await userEvent.clear(primary);
    await userEvent.type(primary, '#12');
    expect(save).toBeDisabled();
    expect(screen.getAllByText('Must be a hex colour, like #d10f49').length).toBeGreaterThan(0);
    await userEvent.type(primary, '3456');
    await pick('Heading font', 'Georgia');
    await waitFor(() => expect(api.to(`POST ${S}/theme/preview`).length).toBeGreaterThanOrEqual(2));
    expect(api.to(`POST ${S}/theme/preview`).at(-1)?.body).toMatchObject({ theme: { primaryColor: '#123456', headingFont: 'georgia' } });

    await userEvent.click(save);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.to(`PUT ${S}/theme`)[0]?.body).toMatchObject({ primaryColor: '#123456', headingFont: 'georgia', baseFontSize: 15 });
  });

  it('hides the dark colours in always-light mode', async () => {
    mockApi({ [`POST ${S}/theme/preview`]: rendered });
    page(view());
    expect(screen.getByRole('textbox', { name: 'Dark card' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Always light' }));
    expect(screen.getByText('Emails stay light even when the reader uses dark mode.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Dark card' })).not.toBeInTheDocument();
  });

  it('fills the defaults without saving, and asks before resetting the saved theme', async () => {
    const api = mockApi({ [`POST ${S}/theme/preview`]: rendered, [`POST ${S}/theme/reset`]: { theme } });
    const onSaved = vi.fn(async () => {});
    renderPage(<ThemePanel view={view({ isDefaultTheme: false, theme: { ...theme, primaryColor: '#000000' } })} onSaved={onSaved} />, { session: owner, definition });
    expect(screen.getByRole('textbox', { name: 'Buttons & links' })).toHaveValue('#000000');
    await userEvent.click(screen.getByRole('button', { name: 'Use defaults' }));
    expect(screen.getByRole('textbox', { name: 'Buttons & links' })).toHaveValue('#D10F49');
    expect(screen.getByRole('button', { name: 'Save theme' })).toBeEnabled();
    expect(api.to(`POST ${S}/theme/reset`)).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Reset saved theme' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset the saved theme?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset theme' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.to(`POST ${S}/theme/reset`)).toHaveLength(1);
  });

  it('shows a failed preview and stays read-only for members', async () => {
    mockApi({ [`POST ${S}/theme/preview`]: { status: 500, body: { error: 'The preview failed.' } } });
    page(view({ canManage: false }));
    expect(await screen.findByText('The preview failed.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Buttons & links' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save theme' })).not.toBeInTheDocument();
  });
});

describe('Prompt Injection', () => {
  const P = `${S}/prompts`;
  const system = prompt({ key: 'crm.email_mjml', name: 'System', role: 'system', required: [], placeholders: [], content: 'You write MJML.', isDefault: true });

  it('edits, checks and saves a prompt, then resets it', async () => {
    const api = mockApi({
      [`GET ${P}`]: { prompts: [system, prompt()], canManage: true, maxLength: 8000 },
      [`PUT ${P}/crm.email_mjml.user`]: prompt({ content: 'Please {{instruction}}', version: 4 }),
      [`POST ${P}/crm.email_mjml.user/reset`]: prompt({ content: 'Write: {{instruction}}', isDefault: true, version: 5 }),
    });
    renderPage(<PromptsPanel />, { session: owner, definition });
    const box = await screen.findByRole('textbox', { name: 'Request format' });
    expect(screen.getByRole('textbox', { name: 'Instructions for the AI' })).toHaveValue('You write MJML.');
    const save = screen.getAllByRole('button', { name: 'Save prompt' })[1]!;

    await userEvent.clear(box);
    expect(await screen.findByText('The prompt cannot be empty')).toBeInTheDocument();
    await userEvent.type(box, 'Please do it');
    expect(screen.getByText('Keep {{instruction}} in the prompt; the CRM fills them in.')).toBeInTheDocument();
    expect(save).toBeDisabled();
    await userEvent.clear(box);
    fireEvent.change(box, { target: { value: 'Please {{instruction}}' } });
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() => expect(api.to(`PUT ${P}/crm.email_mjml.user`)).toHaveLength(1));
    expect(api.to(`PUT ${P}/crm.email_mjml.user`)[0]?.body).toEqual({ content: 'Please {{instruction}}', version: 3 });

    await userEvent.click(screen.getAllByRole('button', { name: 'Reset to default' })[1]!);
    const dialog = await screen.findByRole('dialog', { name: 'Reset this prompt?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset to default' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Request format' })).toHaveValue('Write: {{instruction}}'));
    expect(api.to(`POST ${P}/crm.email_mjml.user/reset`)).toHaveLength(1);
  });

  it('shows the placeholders and keeps a member read-only', async () => {
    mockApi({ [`GET ${P}`]: { prompts: [prompt()], canManage: false, maxLength: 8000 } });
    renderPage(<PromptsPanel />, { session: member, definition });
    const chips = await screen.findByLabelText('Placeholders of Request format');
    expect(within(chips).getByText('{{instruction}}')).toBeInTheDocument();
    expect(within(chips).getByText('{{audience}}')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Request format' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save prompt' })).not.toBeInTheDocument();
  });

  it('warns when the prompts are missing and shows a failed load', async () => {
    const api = mockApi({ [`GET ${P}`]: { prompts: [], canManage: true, maxLength: 8000 } });
    const { unmount } = renderPage(<PromptsPanel />, { session: owner, definition });
    expect(await screen.findByText(/The CRM email prompts are not set up on this server yet/)).toBeInTheDocument();
    unmount();
    api.set(`GET ${P}`, { status: 500, body: { error: 'Prompts are down.' } });
    renderPage(<PromptsPanel />, { session: owner, definition });
    expect(await screen.findByText('Prompts are down.')).toBeInTheDocument();
  });
});
