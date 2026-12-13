import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { UploadsAnswer, UploadSettings as Settings } from './api.ts';
import { ADMIN, member, owner } from './fixtures.ts';
import { formats, presetKey, UploadSettings } from './UploadSettings.tsx';

const PATH = `${ADMIN}/settings/uploads`;
const settings = (surface: string, over: Partial<Settings> = {}): Settings => ({
  name: surface, surface, maxImageMb: 15, maxVideoMb: 100, imageFormats: ['jpg', 'png'], videoFormats: ['mp4'], imageCompression: true,
  imageQuality: 80, imageMaxDimension: 1920, videoCompression: false, videoCrf: 28, videoMaxHeight: 1080, imageReview: true,
  defaultCrop: 'NO_CROP',
  cropPresets: [{ key: 'NO_CROP', label: 'No crop (default)', width: 0, height: 0, enabled: true }, { key: 'SQUARE', label: 'Square (1080×1080)', width: 1080, height: 1080, enabled: true }],
  ...over,
});
const item = (surface: string, version: number | null = null, over: Partial<Settings> = {}): UploadsAnswer => ({ surface, settings: settings(surface, over), version, id: version ? `u-${surface}` : null, updatedAt: null });
const all = { items: [item('portals', 2), item('mobile', null, { maxImageMb: 10 }), item('web')] };
const page = (session = owner) => renderPage(<UploadSettings title="Upload settings" />, { session });

describe('Upload settings', () => {
  it('cleans format lists and preset names', () => {
    expect(formats('jpg, .PNG  webp,,jpg')).toEqual(['jpg', 'png', 'webp']);
    expect(presetKey(' Banner 2! ')).toBe('BANNER_2');
  });

  it('shows each surface on its own tab', async () => {
    mockApi({ [`GET ${PATH}`]: all });
    page();
    expect(await screen.findByLabelText('Largest image')).toHaveValue('15');
    await userEvent.click(screen.getByRole('tab', { name: 'Mobile app' }));
    expect(screen.getByLabelText('Largest image')).toHaveValue('10');
  });

  it('checks the numbers and the formats', async () => {
    const api = mockApi({ [`GET ${PATH}`]: all });
    page();
    const max = await screen.findByLabelText('Largest image');
    await userEvent.clear(max);
    await userEvent.type(max, '500');
    await userEvent.clear(screen.getByLabelText('Video formats'));
    await userEvent.click(screen.getByRole('button', { name: 'Save upload settings' }));
    expect(await screen.findByText('Use 1 to 100 MB')).toBeInTheDocument();
    expect(screen.getByText('Allow at least one video format')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}/portals`)).toHaveLength(0);
  });

  it('adds a preset, makes it the default and saves', async () => {
    const api = mockApi({ [`GET ${PATH}`]: all, [`PUT ${PATH}/portals`]: item('portals', 3) });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Add preset' }));
    expect(screen.getByText('Name the preset')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('New preset'), 'Square');
    await userEvent.type(screen.getByLabelText('Width'), '10');
    await userEvent.type(screen.getByLabelText('Height'), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Add preset' }));
    expect(screen.getByText('A preset with that name already exists')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('New preset'));
    await userEvent.type(screen.getByLabelText('New preset'), 'Story');
    await userEvent.clear(screen.getByLabelText('Width'));
    await userEvent.type(screen.getByLabelText('Width'), '1080');
    await userEvent.clear(screen.getByLabelText('Height'));
    await userEvent.type(screen.getByLabelText('Height'), '1920');
    await userEvent.click(screen.getByRole('button', { name: 'Add preset' }));
    expect(screen.getByText('1080 × 1920')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Default crop'));
    await userEvent.click(await screen.findByRole('option', { name: 'Story' }));
    expect(screen.getByRole('button', { name: 'Remove Story' })).toBeDisabled();
    await userEvent.click(screen.getByRole('switch', { name: 'Square (1080×1080) on' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save upload settings' }));
    expect(await screen.findByText('Upload settings saved.')).toBeInTheDocument();
    const body = api.to(`PUT ${PATH}/portals`)[0]?.body as { values: Settings; version: number };
    expect(body.version).toBe(2);
    expect(body.values.defaultCrop).toBe('STORY');
    expect(body.values.cropPresets.map((p) => [p.key, p.enabled])).toEqual([['NO_CROP', true], ['SQUARE', false], ['STORY', true]]);
    expect(body.values.imageFormats).toEqual(['jpg', 'png']);
    expect(body.values.maxImageMb).toBe(15);
  });

  it('shows a failed load and a read-only view', async () => {
    mockApi({ [`GET ${PATH}`]: { status: 500, body: { error: 'Settings are down' } } });
    const { unmount } = page();
    expect(await screen.findByText('Settings are down')).toBeInTheDocument();
    unmount();
    mockApi({ [`GET ${PATH}`]: all });
    page(member);
    expect(await screen.findByLabelText('Largest image')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save upload settings' })).not.toBeInTheDocument();
  });
});

describe('Upload settings, more cases', () => {
  it('shows no tabs for an empty answer, and an unknown surface by its name', async () => {
    mockApi({ [`GET ${PATH}`]: null });
    const { unmount } = page();
    expect(await screen.findByRole('tablist', { name: 'Surface' })).toBeEmptyDOMElement();
    unmount();
    mockApi({ [`GET ${PATH}`]: { items: [item('portals', 1), item('kiosk')] } });
    page();
    expect(await screen.findByRole('tab', { name: 'kiosk' })).toBeInTheDocument();
  });

  it('refuses sizes outside 1 to 8192', async () => {
    mockApi({ [`GET ${PATH}`]: all });
    page();
    await userEvent.type(await screen.findByLabelText('New preset'), 'Huge');
    await userEvent.type(screen.getByLabelText('Width'), '9000');
    await userEvent.type(screen.getByLabelText('Height'), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Add preset' }));
    expect(screen.getByText('Width and height are whole pixels from 1 to 8192')).toBeInTheDocument();
  });

  it('changes formats and switches, removes a preset and asks for empty numbers', async () => {
    const api = mockApi({ [`GET ${PATH}`]: all, [`PUT ${PATH}/portals`]: item('portals', 3) });
    page();
    const formatsField = await screen.findByLabelText('Image formats');
    await userEvent.clear(formatsField);
    await userEvent.type(formatsField, 'png, .GIF');
    await userEvent.click(screen.getByRole('switch', { name: 'Compress images' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Square (1080×1080)' }));
    expect(screen.queryByText('1080 × 1080')).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Quality'));
    await userEvent.click(screen.getByRole('button', { name: 'Save upload settings' }));
    expect(await screen.findByText('Use 1 to 100')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Quality'), '70');
    await userEvent.click(screen.getByRole('button', { name: 'Save upload settings' }));
    expect(await screen.findByText('Upload settings saved.')).toBeInTheDocument();
    const body = api.to(`PUT ${PATH}/portals`)[0]?.body as { values: Settings };
    expect(body.values).toMatchObject({ imageFormats: ['png', 'gif'], imageCompression: false, imageQuality: 70 });
    expect(body.values.cropPresets.map((p) => p.key)).toEqual(['NO_CROP']);
  });

  it('shows a refused save with field errors, and a failed one without', async () => {
    const api = mockApi({
      [`GET ${PATH}`]: all,
      [`PUT ${PATH}/portals`]: { status: 422, body: { error: 'Some fields need attention', fields: { videoCrf: 'Too high for this server' } } },
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Save upload settings' }));
    expect(await screen.findByText('Too high for this server')).toBeInTheDocument();
    expect(screen.getByText('Some fields need attention')).toBeInTheDocument();
    api.set(`PUT ${PATH}/portals`, { status: 500, body: { error: 'Uploads are down' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save upload settings' }));
    expect(await screen.findByText('Uploads are down')).toBeInTheDocument();
  });
});
