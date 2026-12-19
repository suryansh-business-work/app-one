/** Sample answers of the Uploads server, and helpers the page tests share. */
import type { PortalDefinition, Session } from '@dashapp/platform-ui';
import { renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import portal from '../../../portal.json';
import type { FileDetail, FileRow, Folders, RulesView, SavedFile, Storage, UploadLink } from '../api.ts';

export const LIB = '/api/o/acme/library';
export const definition = portal as PortalDefinition;

export const file = (extra: Partial<FileRow> = {}): FileRow => ({
  id: 'f1', portal: 'uploads', name: 'plan.pdf', mime: 'application/pdf', kind: 'document', size: 2048, width: null, height: null, version: 1, folder: null, folderPath: null,
  visibility: 'team', publicUntil: null, note: null, owner: 'asha@acme.com', sender: null, source: 'upload', module: null, field: null, record: null, url: null, previews: true,
  createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', deletedAt: null, deletedBy: null, deleteReason: null, downloads: 3, canChange: true, ...extra,
});
export const photo = (extra: Partial<FileRow> = {}) => file({ id: 'p1', name: 'shop.png', mime: 'image/png', kind: 'image', size: 4 * 1024 * 1024, width: 400, height: 200, folder: 'd1', folderPath: 'Marketing', ...extra });
export const crmFile = (extra: Partial<FileRow> = {}) => file({ id: 'c1', portal: 'crm', name: 'quote.pdf', url: 'https://crm.dashapp.cloud/api/o/acme/files/c1', module: 'deals', field: 'quote', record: 'r9', canChange: false, ...extra });
export const people = { 'asha@acme.com': 'Asha Rao' };
export const detail = (f: FileRow, extra: Partial<FileDetail> = {}): FileDetail => ({
  ...f, publicUrl: null, publicOpens: 0, versions: [], copies: [], people, history: [{ action: 'uploaded', by: 'asha@acme.com', detail: null, reason: null, at: '2026-12-01T10:00:00Z' }], ...extra,
});
export const saved = (f: FileRow, sameAs: SavedFile['sameAs'] = null): SavedFile => ({ ...f, sameAs });

const folder = (id: string, name: string, parent: string | null, files: number, canChange = true) => ({ id, name, parent, createdBy: 'asha@acme.com', createdAt: '2026-12-01T10:00:00Z', files, canChange });
export const folders: Folders = { items: [folder('d2', 'Banners', 'd1', 1), folder('d1', 'Marketing', null, 2), folder('d3', 'Legal', null, 0, false)], top: 4, portals: [
  { portal: 'crm', files: 5, bytes: 9, modules: [{ module: null, files: 1, bytes: 1 }, { module: 'sales-orders', files: 4, bytes: 8 }] },
] };

const defaults = Object.fromEntries(definition.modules[0]!.fields.map((f) => [f.key, f.defaultValue]));
export const rules = (): RulesView => ({
  surfaces: [
    { surface: 'portals', label: 'Portals', values: { ...defaults, title: 'Portals', surface: 'portals' }, id: 'r1', version: 2 },
    { surface: 'mobile', label: 'Mobile app', values: { ...defaults, title: 'Mobile app', surface: 'mobile', imageMaxMb: 5 }, id: null, version: 0 },
    { surface: 'website', label: 'Website and upload links', values: { ...defaults, title: 'Website', surface: 'website' }, id: 'r3', version: 1 },
  ],
  ceilings: { image: 50, video: 200, audio: 100, document: 50, archive: 200 },
  presets: [
    { id: 'sq', version: 1, name: 'Square', width: 100, height: 100, active: true },
    { id: 'big', version: 1, name: 'Huge', width: 8000, height: 4000, active: true },
    { id: 'off', version: 1, name: 'Old banner', width: 800, height: 200, active: false },
  ],
});
export const storage = (extra: Partial<Storage> = {}): Storage => ({
  days: 30, everyone: true, files: 12, bytes: 12 * 1024 * 1024, library: { files: 8, bytes: 8 * 1024 * 1024 }, trash: { files: 1, bytes: 1024 }, used: 9 * 1024 * 1024, limit: 0,
  portals: [{ key: 'uploads', files: 8, bytes: 8 * 1024 * 1024 }, { key: 'crm', files: 4, bytes: 4 * 1024 * 1024 }], kinds: [{ key: 'image', files: 12, bytes: 12 * 1024 * 1024 }],
  people: [{ key: 'asha@acme.com', files: 1, bytes: 1024 }], sources: [{ key: 'link', files: 2, bytes: 2048 }, { key: 'fax', files: 1, bytes: 1 }], names: people, growth: [{ day: '2026-12-01', files: 2, bytes: 1048576 }, { day: '2026-12-02', files: 0, bytes: 0 }], largest: [photo(), crmFile()], ...extra,
});
export const link = (extra: Partial<UploadLink> = {}): UploadLink => ({
  id: 'l1', title: 'Event photos', message: '', folder: 'd1', folderPath: 'Marketing', visibility: 'team', kinds: ['image', 'video'], maxFiles: 10, maxMb: 25, askName: true,
  expiresAt: '2026-12-31T10:00:00Z', files: 2, bytes: 2048, createdBy: 'asha@acme.com', createdAt: '2026-12-01T10:00:00Z', lastAt: '2026-12-02T10:00:00Z', status: 'active', ...extra,
});

export const as = (role: 'admin' | 'member'): Session => sessionAs('uploads', role);
export const show = (ui: ReactElement, { role = 'admin', path }: { role?: 'admin' | 'member'; path?: string } = {}) => renderPage(ui, { definition, session: as(role), path });

/** Picks `option` in the select field named `label`. */
export async function pick(label: string | RegExp, option: string | RegExp, scope: HTMLElement = document.body) {
  fireEvent.mouseDown(within(scope).getByRole('combobox', { name: label }));
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: option }));
}
export const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
export const click = (name: string | RegExp, role = 'button') => fireEvent.click(screen.getByRole(role, { name }));
/** Waits until a question that was answered is off the screen. */
export const closed = () => waitFor(() => { if (screen.queryByRole('button', { name: 'Cancel' })) throw new Error('A dialog is still open.'); });
/** Reads the toast that says `text` and closes it, so the next one shows. */
export async function said(text: string) {
  const toast = (await screen.findByText(text)).closest<HTMLElement>('.MuiAlert-root')!;
  fireEvent.click(within(toast).getByRole('button', { name: 'Close', hidden: true }));
  await waitFor(() => { if (screen.queryByText(text)) throw new Error('The toast is still there.'); });
}
export const upload = (label: string, files: File[]) => fireEvent.change(screen.getByLabelText(label), { target: { files } });

/** A browser that can draw: what was drawn, and the size of every picture it writes. */
export function drawing({ width = 400, height = 200, bytes = 10, writes }: { width?: number; height?: number; bytes?: number; writes?: string } = {}) {
  const ctx = { scale: vi.fn(), translate: vi.fn(), rotate: vi.fn(), drawImage: vi.fn(), fillRect: vi.fn(), fillStyle: '', imageSmoothingQuality: '' };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, mime) => done(new Blob(['x'.repeat(bytes)], { type: writes ?? mime })));
  const source = { width, height, close: vi.fn() } as unknown as ImageBitmap;
  vi.stubGlobal('createImageBitmap', vi.fn(async () => source));
  return { ctx, toBlob, source };
}
