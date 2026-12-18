import { uploadFile } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { admin, M, page, R } from '../fixtures.ts';
import { ImageField, Images, imageUrl, nameOfFile } from './Images.tsx';

// Uploads use XMLHttpRequest, which jsdom does not answer.
vi.mock('@dashapp/platform-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dashapp/platform-ui')>()),
  uploadFile: vi.fn(async (_org: string, file: File) => ({ id: 'f9', name: file.name, mime: file.type, size: file.size })),
}));
vi.setConfig({ testTimeout: 30_000 });

const team = record({ name: 'Our team', folder: 'people', file: { id: 'f1', name: 'team.png', mime: 'image/png', size: 2048 } }, { id: 'i1', version: 2 });
const loose = record({ name: 'Logo', file: null }, { id: 'i2' });
const LIST = `GET ${M('images')}`;
const png = new File(['x'], 'new-office_2026.png', { type: 'image/png' });
const pick = async (name: string, action: string) => {
  await userEvent.click(await screen.findByRole('button', { name: `${name} actions` }));
  await userEvent.click(await screen.findByRole('menuitem', { name: action }));
};
const choose = async (box: HTMLElement, option: string) => {
  await userEvent.click(box);
  await userEvent.click(screen.getByRole('option', { name: option }));
};

describe('Images', () => {
  it('names a picture after its file and gives it a public address', () => {
    expect(nameOfFile('team-photo_2026.jpg')).toBe('team photo 2026');
    expect(nameOfFile('.png')).toBe('Image');
    expect(imageUrl('acme', 'i1')).toBe(`${window.location.origin}/media/acme/i1`);
  });

  it('shows the library and uploads into a folder', async () => {
    const api = mockApi({ [LIST]: page([team, loose]), [`POST ${M('images')}`]: team });
    renderPage(<Images title="Images" />, admin);
    expect(await screen.findByAltText('Our team')).toHaveAttribute('src', imageUrl('acme', 'i1'));
    expect(screen.getByText('2 KB')).toBeInTheDocument();
    await userEvent.upload(screen.getByTestId('image-upload'), png);
    await vi.waitFor(() => expect(api.to(`POST ${M('images')}`)).toHaveLength(1));
    expect(api.to(`POST ${M('images')}`)[0]!.body).toEqual({ values: { name: 'new office 2026', folder: null, file: { id: 'f9', name: png.name, mime: 'image/png', size: 1 } } });
    await choose(screen.getByRole('combobox', { name: 'Folder' }), 'People');
    await userEvent.upload(screen.getByTestId('image-upload'), png);
    await vi.waitFor(() => expect(api.to(`POST ${M('images')}`)[1]?.body).toMatchObject({ values: { folder: 'people' } }));
    expect(vi.mocked(uploadFile).mock.calls[0]![2]).toEqual({ module: 'images', field: 'file' });
  });

  it('renames, moves, replaces and deletes a picture', async () => {
    const api = mockApi({ [LIST]: page([team]), [`PUT ${R('images', 'i1')}`]: team, [`DELETE ${R('images', 'i1')}`]: { status: 204 } });
    const puts = () => api.to(`PUT ${R('images', 'i1')}`).map((c) => (c.body as { values: Record<string, unknown> }).values);
    renderPage(<Images title="Images" />, admin);
    await pick('Our team', 'Rename');
    const name = within(await screen.findByRole('dialog')).getByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'The team');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Rename' }));
    await vi.waitFor(() => expect(puts()[0]).toMatchObject({ name: 'The team', folder: 'people' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await pick('Our team', 'Move to folder');
    await choose(within(await screen.findByRole('dialog')).getByRole('combobox', { name: 'Folder' }), 'No folder');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move' }));
    await vi.waitFor(() => expect(puts()[1]).toMatchObject({ folder: null }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await pick('Our team', 'Replace');
    await userEvent.upload(screen.getByTestId('image-replace'), png);
    await vi.waitFor(() => expect(puts()[2]).toMatchObject({ file: { id: 'f9' } }));

    await pick('Our team', 'Delete');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await vi.waitFor(() => expect(api.to(`DELETE ${R('images', 'i1')}`)).toHaveLength(1));
  });

  it('says why the library cannot load', async () => {
    mockApi({ [LIST]: { status: 500, body: { error: 'Images are unavailable' } } });
    renderPage(<Images title="Images" />, admin);
    expect(await screen.findByText('Images are unavailable')).toBeInTheDocument();
  });
});

describe('Image field', () => {
  function Form() {
    const [url, setUrl] = useState('');
    return <ImageField label="Share image" value={url} onChange={setUrl} help="1200 × 630" />;
  }

  it('takes an address typed or picked from the library', async () => {
    mockApi({ [LIST]: page([team]) });
    renderPage(<Form />, admin);
    await userEvent.click(screen.getByRole('button', { name: 'Choose share image' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Choose share image' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Use' }));
    expect(screen.getByLabelText('Share image')).toHaveValue(imageUrl('acme', 'i1'));
    await userEvent.clear(screen.getByLabelText('Share image'));
    await userEvent.type(screen.getByLabelText('Share image'), 'https://cdn.acme.com/a.png');
    expect(screen.getByLabelText('Share image')).toHaveValue('https://cdn.acme.com/a.png');
  });
});
