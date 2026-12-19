import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { definition, owner } from '../../fixtures.ts';
import type { AiPrompt, Asset, EmailSettingsView, ThemeValues } from '../api.ts';
import { TemplatesPage } from '../TemplatesPage.tsx';
import { PromptsPanel } from './PromptsPanel.tsx';
import { ThemePanel } from './ThemePanel.tsx';

vi.setConfig({ testTimeout: 30_000 });

// Uploads skip XMLHttpRequest in jsdom.
vi.mock('@dashapp/platform-ui', async (importOriginal) => {
  const real = await importOriginal<typeof import('@dashapp/platform-ui')>();
  return { ...real, uploadFile: vi.fn(async (_org: string, file: File) => ({ id: 'f9', name: file.name, mime: file.type, size: file.size })) };
});

const S = '/api/o/acme/crm/email-settings';
const T = '/api/o/acme/crm/email-templates';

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
  theme, defaults: theme, isDefaultTheme: true, assets: [asset()],
  emailLogo: null, orgLogoUrl: null, maxAssets: 100,
  fonts: [{ key: 'inter', label: 'Inter', stack: 'Inter, sans-serif' }, { key: 'georgia', label: 'Georgia', stack: 'Georgia, serif' }],
  ranges: [
    { key: 'baseFontSize', label: 'Base font size', min: 13, max: 18 }, { key: 'contentPadding', label: 'Content padding', min: 16, max: 48 },
    { key: 'buttonRadius', label: 'Button radius', min: 0, max: 28 }, { key: 'panelRadius', label: 'Panel radius', min: 0, max: 28 },
  ],
  canManage: true, updatedBy: 'owner@acme.com', updatedAt: '2026-10-01T10:00:00Z', ...over,
});

const prompt = (over: Partial<AiPrompt> = {}): AiPrompt => ({
  key: 'crm.email_mjml.user', name: 'Request', description: 'The request', role: 'user', required: ['instruction'], placeholders: ['instruction'],
  content: 'Write: {{instruction}} now', defaultContent: 'Write: {{instruction}}', isDefault: false, version: 3, updatedBy: null, updatedAt: null,
  maxLength: 8000, ...over,
});

const rendered = { html: '<p>Starter</p>', errors: [], detectedVariables: [] };

/** A network failure that is not an `Error` (fetch rejects with a plain value). */
const offline = () => { throw 'offline'; }; // eslint-disable-line @typescript-eslint/only-throw-error -- the fallback message is under test

/** A response whose body arrives when the test says so. */
function slowResponse() {
  let settle: { resolve: (text: string) => void; reject: (e: unknown) => void } = { resolve: () => {}, reject: () => {} };
  const body = new Promise<string>((resolve, reject) => { settle = { resolve, reject }; });
  const response = new Response('{}', { status: 200 });
  Object.defineProperty(response, 'text', { value: () => body });
  return { response, settle: () => settle };
}

/** Reads a toast and closes it, so the next one can show. */
async function toast(text: string) {
  const alert = (await screen.findByText(text, { selector: '.MuiSnackbar-root .MuiAlert-message' })).closest('.MuiAlert-root') as HTMLElement;
  await userEvent.click(within(alert).getByRole('button', { name: 'Close', hidden: true }));
  await waitFor(() => expect(screen.queryByText(text, { selector: '.MuiSnackbar-root .MuiAlert-message' })).not.toBeInTheDocument());
}


describe('Email settings page, more', () => {
  it('shows a load failure without a reason, an empty library, and goes back to the templates', async () => {
    const api = mockApi({ [`GET ${S}`]: offline, [`POST ${T}/table`]: { rows: [], total: 0, canManage: true } });
    renderPage(<TemplatesPage title="Email templates" />, { session: owner, definition, path: '/o/acme/email-templates/settings' });
    expect(await screen.findByText('Email settings could not be loaded.')).toBeInTheDocument();
    api.set(`GET ${S}`, view({ assets: [] }));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('tab', { name: 'Logos & Images' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/items$/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Email templates' }));
    expect(await screen.findByText('No templates yet. Click "New template" to create your first one.')).toBeInTheDocument();
  });
});

describe('Theme Configuration, more', () => {
  it('waits for valid colours before previewing, and ignores a preview that failed after a newer one started', async () => {
    const slow = slowResponse();
    let n = 0;
    const api = mockApi({ [`POST ${S}/theme/preview`]: () => { n += 1; return n === 1 ? slow.response : rendered; } });
    renderPage(<ThemePanel view={view()} onSaved={vi.fn(async () => {})} />, { session: owner, definition });
    await waitFor(() => expect(api.to(`POST ${S}/theme/preview`)).toHaveLength(1));
    fireEvent.change(screen.getByRole('textbox', { name: 'Buttons & links' }), { target: { value: '#12' } });
    await act(async () => { await new Promise((r) => { setTimeout(r, 700); }); });
    expect(api.to(`POST ${S}/theme/preview`)).toHaveLength(1);
    fireEvent.change(screen.getByRole('textbox', { name: 'Buttons & links' }), { target: { value: '#123456' } });
    await waitFor(() => expect(api.to(`POST ${S}/theme/preview`)).toHaveLength(2), { timeout: 3000 });
    await act(async () => { slow.settle().reject(new Error('Stale preview failed')); });
    expect(screen.queryByText('Stale preview failed')).not.toBeInTheDocument();
  });

  it('says the preview failed when there is no reason', async () => {
    mockApi({ [`POST ${S}/theme/preview`]: offline });
    renderPage(<ThemePanel view={view()} onSaved={vi.fn(async () => {})} />, { session: owner, definition });
    expect(await screen.findByText('The preview failed')).toBeInTheDocument();
  });

  it('saves sliders and dark colours, and shows a failed save', async () => {
    const extra = { key: 'lineHeight' as keyof ThemeValues, label: 'Line height', min: 1, max: 3 };
    const api = mockApi({ [`POST ${S}/theme/preview`]: rendered, [`PUT ${S}/theme`]: { status: 422, body: { error: 'The theme is not valid.' } } });
    const onSaved = vi.fn(async () => {});
    renderPage(<ThemePanel view={view({ ranges: [...view().ranges, extra], theme: { ...theme, lineHeight: 2 } as ThemeValues })} onSaved={onSaved} />, { session: owner, definition });
    // A range the CRM has no label for keeps the server's label.
    expect(screen.getByRole('slider', { name: 'Line height' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('slider', { name: 'Body text size' }), { target: { value: '16' } });
    fireEvent.change(screen.getByRole('slider', { name: 'Side padding' }), { target: { value: '40' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Dark card' }), { target: { value: '#222222' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save theme' }));
    expect(await screen.findByText('The theme is not valid.')).toBeInTheDocument();
    expect(api.to(`PUT ${S}/theme`)[0]?.body).toMatchObject({ baseFontSize: 16, contentPadding: 40, darkCardColor: '#222222' });
    expect(onSaved).not.toHaveBeenCalled();
    api.set(`PUT ${S}/theme`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Save theme' }));
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save theme' })).toBeEnabled();
  });

  it('keeps the saved theme when the reset is cancelled or fails', async () => {
    const api = mockApi({ [`POST ${S}/theme/preview`]: rendered, [`POST ${S}/theme/reset`]: { status: 500, body: { error: 'Reset is down.' } } });
    const onSaved = vi.fn(async () => {});
    renderPage(<ThemePanel view={view({ isDefaultTheme: false })} onSaved={onSaved} />, { session: owner, definition });
    await userEvent.click(screen.getByRole('button', { name: 'Reset saved theme' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Reset the saved theme?' })).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${S}/theme/reset`)).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Reset saved theme' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Reset the saved theme?' })).getByRole('button', { name: 'Reset theme' }));
    await toast('Reset is down.');
    api.set(`POST ${S}/theme/reset`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Reset saved theme' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Reset the saved theme?' })).getByRole('button', { name: 'Reset theme' }));
    await toast('Resetting failed');
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe('Prompt Injection, more', () => {
  const P = `${S}/prompts`;

  it('retries a failed load and names a prompt the CRM does not know by its own name', async () => {
    const api = mockApi({ [`GET ${P}`]: offline });
    renderPage(<PromptsPanel />, { session: owner, definition });
    expect(await screen.findByText('Loading failed')).toBeInTheDocument();
    api.set(`GET ${P}`, { prompts: [prompt({ key: 'crm.other', name: 'Other prompt', description: 'Something new', required: [], placeholders: [] })], canManage: true, maxLength: 8000 });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('textbox', { name: 'Other prompt' })).toBeInTheDocument();
    expect(screen.getByText('Something new')).toBeInTheDocument();
  });

  it('shows failed saves and resets, and keeps the prompt when the reset is cancelled', async () => {
    const api = mockApi({
      [`GET ${P}`]: { prompts: [prompt()], canManage: true, maxLength: 8000 },
      [`PUT ${P}/crm.email_mjml.user`]: { status: 409, body: { error: 'Someone else changed this prompt.' } },
      [`POST ${P}/crm.email_mjml.user/reset`]: { status: 500, body: { error: 'Reset is down.' } },
    });
    renderPage(<PromptsPanel />, { session: owner, definition });
    const box = await screen.findByRole('textbox', { name: 'Request format' });
    fireEvent.change(box, { target: { value: 'Please {{instruction}}' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save prompt' }));
    expect(await screen.findByText('Someone else changed this prompt.')).toBeInTheDocument();
    api.set(`PUT ${P}/crm.email_mjml.user`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Save prompt' }));
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    expect(box).toHaveValue('Please {{instruction}}');

    await userEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Reset this prompt?' })).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${P}/crm.email_mjml.user/reset`)).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Reset this prompt?' })).getByRole('button', { name: 'Reset to default' }));
    await toast('Reset is down.');
    api.set(`POST ${P}/crm.email_mjml.user/reset`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Reset this prompt?' })).getByRole('button', { name: 'Reset to default' }));
    await toast('Resetting failed');
    expect(api.to(`POST ${P}/crm.email_mjml.user/reset`)).toHaveLength(2);
  });
});
