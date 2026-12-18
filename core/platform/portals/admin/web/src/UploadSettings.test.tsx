import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { M, owner } from './fixtures.ts';
import { UploadSettings } from './UploadSettings.tsx';

const PATH = `GET ${M}/upload-settings`;
const withUploads = { ...owner, apps: [...owner.apps, { id: 'uploads', name: 'Uploads', group: 'operations', summary: 'Files', url: 'https://uploads.dashapp.cloud/' }] };
const page = (session = withUploads) => renderPage(<UploadSettings title="Upload settings" />, { session });

describe('Upload settings', () => {
  it('points to the Uploads portal and shows what was saved here before', async () => {
    mockApi({ [PATH]: { items: [record({ surface: 'portals', maxImageMb: 15, imageFormats: ['jpg', 'png'] }, { id: 'u1' }), record({ surface: 'kiosk' }, { id: 'u2' })] } });
    page();
    expect(screen.getByRole('link', { name: 'Open upload rules' })).toHaveAttribute('href', 'https://uploads.dashapp.cloud/o/acme/rules');
    expect(screen.getByRole('link', { name: 'Open crop presets' })).toHaveAttribute('href', 'https://uploads.dashapp.cloud/o/acme/presets');
    for (const t of ['Portals', 'kiosk', '15 MB', 'jpg, png']) expect(await screen.findByText(t)).toBeInTheDocument();
    expect(screen.getByText('Nothing uses these values any more. Set the ones you still want in Uploads.')).toBeInTheDocument();
  });

  it('says when nothing was saved, when reading fails and when there is no Uploads portal', async () => {
    mockApi({ [PATH]: { items: [] } });
    const { unmount } = page(owner);
    expect(await screen.findByText('Nothing was saved here.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open upload rules' })).toBeDisabled();
    unmount();
    mockApi({ [PATH]: { status: 500, body: { error: 'Settings are down' } } });
    page();
    expect(await screen.findByText('Settings are down')).toBeInTheDocument();
  });
});
