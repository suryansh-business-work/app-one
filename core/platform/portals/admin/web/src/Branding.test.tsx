import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Branding } from './Branding.tsx';
import { ADMIN, member, owner } from './fixtures.ts';

const upload = vi.hoisted(() => vi.fn());
vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), uploadFile: upload }));

const PATH = `${ADMIN}/settings/branding`;
const stored = record({ appName: 'Acme', key: 'default', primaryColor: '#5B3DF5', fontFamily: 'poppins', colorMode: 'dark', tagline: 'Hello' }, { id: 'b1', version: 4 });
const page = (session = owner) => renderPage(<Branding title="Branding" />, { session });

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
        appName: 'Acme', tagline: 'Hello', primaryColor: '#5B3DF5', accentColor: '', colorMode: 'dark', fontFamily: 'poppins',
        supportEmail: '', supportPhone: '', website: 'https://acme.com', termsUrl: '', privacyUrl: '', emailFooter: '',
        logo, logoDark: null, favicon: null, loginBackground: null,
      },
      version: 4,
    });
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
