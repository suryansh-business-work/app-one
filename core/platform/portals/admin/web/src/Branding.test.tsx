import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Branding } from './Branding.tsx';
import { ADMIN, definition, member, owner } from './fixtures.ts';

const upload = vi.hoisted(() => vi.fn());
vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), uploadFile: upload }));

const PATH = `${ADMIN}/settings/branding`;
const stored = record({ appName: 'Acme', key: 'default', primaryColor: '#5B3DF5', fontFamily: 'poppins', colorMode: 'dark', tagline: 'Hello' }, { id: 'b1', version: 4 });
const page = (session = owner) => renderPage(<Branding title="Branding" />, { definition, session });

describe('Branding', () => {
  beforeEach(() => upload.mockReset());

  it('starts from the organization name when nothing is saved', async () => {
    mockApi({ [`GET ${PATH}`]: { record: null } });
    page();
    expect(await screen.findByLabelText('App name')).toHaveValue('Acme Corp');
    expect(within(screen.getByRole('figure', { name: 'Preview' })).getByText('Acme Corp')).toBeInTheDocument();
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${PATH}`]: { status: 500, body: { error: 'Settings are down' } } });
    page();
    expect(await screen.findByText('Settings are down')).toBeInTheDocument();
  });

  it('checks colours and links before saving', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { record: stored } });
    page();
    const primary = await screen.findByLabelText('Main colour');
    await userEvent.clear(primary);
    await userEvent.type(primary, 'purple');
    await userEvent.type(screen.getByLabelText('Website'), 'acme.com');
    await userEvent.clear(screen.getByLabelText('App name'));
    await userEvent.click(screen.getByRole('button', { name: 'Save branding' }));
    expect(await screen.findByText('Use a hex colour like #5B3DF5')).toBeInTheDocument();
    expect(screen.getByText('Use a web address that starts with https://')).toBeInTheDocument();
    expect(screen.getByText('App name is required')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}`)).toHaveLength(0);
  });

  it('uploads a logo and saves at the stored version', async () => {
    const logo = { id: 'f1', name: 'logo.png', mime: 'image/png', size: 100 };
    upload.mockResolvedValue(logo);
    const api = mockApi({ [`GET ${PATH}`]: { record: stored }, [`PUT ${PATH}`]: { record: { ...stored, version: 5 } } });
    page();
    await userEvent.type(await screen.findByLabelText('Website'), 'https://acme.com');
    fireEvent.change(screen.getByLabelText('Logo'), { target: { files: [new File(['x'], 'logo.png', { type: 'image/png' })] } });
    expect(await screen.findByText('Logo: logo.png')).toBeInTheDocument();
    expect(upload.mock.calls[0]?.[2]).toEqual({ module: 'branding', field: 'logo' });
    await userEvent.click(screen.getByRole('button', { name: 'Save branding' }));
    expect(await screen.findByText('Branding saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}`)[0]?.body).toEqual({
      values: {
        appName: 'Acme', tagline: 'Hello', primaryColor: '#5B3DF5', accentColor: '', primaryColorDark: '', accentColorDark: '', colorMode: 'dark', fontFamily: 'poppins',
        supportEmail: '', supportPhone: '', website: 'https://acme.com', termsUrl: '', privacyUrl: '', emailFooter: '',
        logo, logoDark: null, favicon: null, loginBackground: null, emailLogo: null, appIcon: null, appSplash: null, tokens: '{"light":{},"dark":{}}',
      },
      version: 4,
    });
  });

  it('takes ready-made colours, previews them on dark and warns about what is hard to read', async () => {
    const warning = 'White text on the main colour is hard to read: 1.5 to 1, where 4.5 is needed.';
    const api = mockApi({ [`GET ${PATH}`]: { record: stored, warnings: [warning] }, [`PUT ${PATH}`]: { record: stored, warnings: [] } });
    page();
    expect(await screen.findByText(warning)).toBeInTheDocument();
    const name = within(screen.getByRole('figure', { name: 'Preview' })).getByText('Acme');
    expect(name.parentElement).toHaveStyle({ backgroundColor: '#5B3DF5' });
    await userEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(name.parentElement).toHaveStyle({ backgroundColor: '#5B3DF5' });
    await userEvent.click(screen.getByRole('button', { name: 'Ocean' }));
    expect(name.parentElement).toHaveStyle({ backgroundColor: '#7DD3FC' });
    await userEvent.type(screen.getByLabelText('Email footer'), 'Acme, Pune');
    expect(within(screen.getByRole('figure', { name: 'Preview' })).getByText('Acme, Pune')).toHaveStyle({ color: '#a1a1aa' });
    await userEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(name.parentElement).toHaveStyle({ backgroundColor: '#075985' });
    await userEvent.click(screen.getByLabelText('Font'));
    expect((await screen.findAllByRole('option')).length).toBeGreaterThan(30);
    await userEvent.click(screen.getByRole('option', { name: 'Sora' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save branding' }));
    expect(await screen.findByText('Branding saved.')).toBeInTheDocument();
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    expect((api.to(`PUT ${PATH}`)[0]!.body as { values: unknown }).values).toMatchObject({ primaryColor: '#075985', accentColor: '#0F766E', primaryColorDark: '#7DD3FC', accentColorDark: '#5EEAD4', fontFamily: 'sora' });
  });

  it('takes a colour of the own theme, and drops them all again', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { record: { ...stored, values: { ...stored.values, tokens: '{"dark":{"text":"#abc"}}' } } }, [`PUT ${PATH}`]: { record: stored } });
    page();
    fireEvent.change(await screen.findByLabelText('Pick: Page'), { target: { value: '#f0f0f0' } });
    expect(screen.getByLabelText('Page')).toHaveValue('#f0f0f0');
    await userEvent.type(screen.getByLabelText('Text'), '#dddddd');
    expect(screen.getAllByText(/Hard to read/).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(screen.getByLabelText('Pick: Text')).toHaveValue('#aabbcc');
    await userEvent.click(screen.getByRole('button', { name: "Use the app's own dark colours" }));
    expect(screen.getByLabelText('Text')).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Dark' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save branding' }));
    expect(await screen.findByText('Branding saved.')).toBeInTheDocument();
    expect((api.to(`PUT ${PATH}`)[0]!.body as { values: unknown }).values).toMatchObject({ tokens: '{"light":{"background":"#f0f0f0","text":"#dddddd"},"dark":{}}' });
  });

  it('puts server field errors under the fields', async () => {
    mockApi({
      [`GET ${PATH}`]: { record: stored },
      [`PUT ${PATH}`]: { status: 422, body: { error: 'Some fields need attention', fields: { appName: 'App name must be 80 characters or fewer' } } },
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Save branding' }));
    expect(await screen.findByText('App name must be 80 characters or fewer')).toBeInTheDocument();
  });

  it('lets members look only', async () => {
    mockApi({ [`GET ${PATH}`]: { record: stored } });
    page(member);
    expect(await screen.findByLabelText('App name')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save branding' })).not.toBeInTheDocument();
  });
});

describe('Branding, more cases', () => {
  beforeEach(() => upload.mockReset());

  it('treats an empty answer as nothing saved and creates the record', async () => {
    const api = mockApi({ [`GET ${PATH}`]: null, [`PUT ${PATH}`]: { record: stored } });
    page();
    expect(await screen.findByLabelText('App name')).toHaveValue('Acme Corp');
    await userEvent.click(screen.getByRole('button', { name: 'Save branding' }));
    expect(await screen.findByText('Branding saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}`)[0]?.body).toMatchObject({ version: null });
  });

  it('previews the accent, the system font, the logo and the footer', async () => {
    const logo = { id: 'f7', name: 'mark.png', mime: 'image/png', size: 1 };
    mockApi({ [`GET ${PATH}`]: { record: { ...stored, values: { ...stored.values, accentColor: '#F59E0B', fontFamily: 'system', emailFooter: 'Sent by Acme', logo } } } });
    page();
    const preview = await screen.findByRole('figure', { name: 'Preview' });
    expect(within(preview).getByText('Sent by Acme')).toBeInTheDocument();
    expect(within(preview).getByText('Hello')).toBeInTheDocument();
    expect(preview.querySelector('img')?.getAttribute('src')).toContain('f7');
    expect(screen.getByText('Logo: mark.png')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove logo' }));
    expect(screen.queryByText('Logo: mark.png')).not.toBeInTheDocument();
    expect(preview.querySelector('img')).toBeNull();
    await userEvent.clear(screen.getByLabelText('App name'));
    expect(within(preview).getByText('App name')).toBeInTheDocument();
  });

  it('refuses a file that is not an image, ignores an empty pick and shows failed uploads', async () => {
    upload.mockRejectedValueOnce(new Error('Too large')).mockRejectedValueOnce('offline');
    mockApi({ [`GET ${PATH}`]: { record: stored } });
    page();
    const favicon = await screen.findByLabelText('Favicon');
    fireEvent.change(favicon, { target: { files: [] } });
    fireEvent.change(favicon, { target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] } });
    expect(await screen.findByText('Upload an image')).toBeInTheDocument();
    expect(upload).not.toHaveBeenCalled();
    fireEvent.change(favicon, { target: { files: [new File(['x'], 'f.png', { type: 'image/png' })] } });
    expect(await screen.findByText('Too large')).toBeInTheDocument();
    fireEvent.change(favicon, { target: { files: [new File(['x'], 'f.png', { type: 'image/png' })] } });
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
  });

  it('shows a failed save without field errors', async () => {
    mockApi({ [`GET ${PATH}`]: { record: stored }, [`PUT ${PATH}`]: { status: 500, body: { error: 'Branding is down' } } });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Save branding' }));
    expect(await screen.findByText('Branding is down')).toBeInTheDocument();
    expect(screen.queryByText('Branding saved.')).not.toBeInTheDocument();
  });
});
