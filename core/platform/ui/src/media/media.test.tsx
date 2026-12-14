import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '../testing.tsx';
import { IMAGE_TYPES, ImageLibrary, fileSize, uploadProblem, type LibraryImage } from './ImageLibrary.tsx';

const hero: LibraryImage = { id: '1', url: 'https://cdn.test/hero.png', name: 'Hero', group: 'Banners', size: 2048, width: 800, height: 600 };
const logo: LibraryImage = { id: '2', url: 'https://cdn.test/logo.png', name: 'Logo', size: 500 };
const footer: LibraryImage = { id: '3', url: 'https://cdn.test/footer.png', name: 'Footer', group: null };
const images = [hero, logo, footer];
const groups = ['Banners', 'Icons'];

const png = (name: string, bytes = 10) => new File(['x'.repeat(bytes)], name, { type: 'image/png' });

function captureToasts() {
  const messages: string[] = [];
  const listen = (event: Event) => messages.push((event as CustomEvent<{ message: string }>).detail.message);
  window.addEventListener('dashapp:notify', listen);
  return { messages, stop: () => window.removeEventListener('dashapp:notify', listen) };
}

function deferred() {
  let resolve!: () => void;
  let reject!: (err: Error) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const choose = async (label: string, option: string, scope: HTMLElement = document.body) => {
  await userEvent.click(within(scope).getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
const openMenu = async (name: string) => userEvent.click(screen.getByRole('button', { name: `${name} actions` }));
const pick = async (item: string) => userEvent.click(await screen.findByRole('menuitem', { name: item }));

describe('fileSize and uploadProblem', () => {
  it('formats sizes and explains why a file cannot be uploaded', () => {
    expect(fileSize(500)).toBe('500 B');
    expect(fileSize(1536)).toBe('1.5 KB');
    expect(fileSize(1.4 * 1024 * 1024)).toBe('1.4 MB');
    expect(uploadProblem(png('a.png'), IMAGE_TYPES, 5)).toBeNull();
    expect(uploadProblem(new File(['x'], 'a.pdf', { type: 'application/pdf' }), 'image/png, image/gif', 5)).toBe('a.pdf is not a supported image (PNG, GIF).');
    expect(uploadProblem(png('big.png', 2048), IMAGE_TYPES, 0.001)).toBe('big.png is larger than 0.001 MB.');
  });
});

describe('ImageLibrary', () => {
  // Menus, dialogs and popovers make these MUI flows slow on a loaded CI runner; give this file room.
  vi.setConfig({ testTimeout: 15_000 });

  it('lists, searches, filters by folder and picks images', async () => {
    const onSelect = vi.fn();
    renderPage(<ImageLibrary images={images} groups={groups} limit={5} onSelect={onSelect} />);
    expect(screen.getByText('3 / 5')).toBeInTheDocument();
    expect(screen.getByText('PNG, JPEG, WEBP, GIF up to 5 MB each.')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Images' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(list).getByText('2 KB')).toBeInTheDocument();
    expect(within(list).getByText('500 B')).toBeInTheDocument();

    await userEvent.click(within(list).getAllByRole('button', { name: 'Use' })[1]!);
    expect(onSelect).toHaveBeenCalledWith(logo);

    const search = screen.getByRole('textbox', { name: 'Search images' });
    fireEvent.change(search, { target: { value: ' HERO ' } });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.change(search, { target: { value: ' HERO zzz' } });
    expect(screen.getByText('No images match.')).toBeInTheDocument();
    fireEvent.change(search, { target: { value: '' } });

    await choose('Folder', 'Icons');
    expect(screen.getByText('No images match.')).toBeInTheDocument();
    await choose('Folder', 'Banners');
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    await choose('Folder', 'All images');
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
  });

  it('previews from the card and the menu, and closes the menu', async () => {
    renderPage(<ImageLibrary images={images} groups={groups} limit={5} onSelect={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Preview Hero' }));
    let dialog = await screen.findByRole('dialog', { name: 'Hero' });
    expect(within(dialog).getByText('800 × 600 · 2 KB · Banners')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close preview' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await openMenu('Footer');
    expect(screen.queryByRole('menuitem', { name: 'Rename' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument();
    await pick('Preview');
    dialog = await screen.findByRole('dialog', { name: 'Footer' });
    expect(within(dialog).getByRole('img', { name: 'Footer' })).toHaveAttribute('src', footer.url);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await openMenu('Logo');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });

  it('shows loading, an error and an empty library', () => {
    const view = renderPage(<ImageLibrary images={[]} loading />);
    expect(screen.getByRole('progressbar', { name: 'Loading images' })).toBeInTheDocument();
    expect(screen.queryByText('No images yet.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Folder' })).not.toBeInTheDocument();
    view.unmount();
    renderPage(<ImageLibrary images={[]} error="Could not load the images" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the images');
    expect(screen.getByText('No images yet.')).toBeInTheDocument();
  });

  it('uploads checked files up to the limit, showing progress', async () => {
    const toasts = captureToasts();
    const first = deferred();
    const second = deferred();
    const progress: Array<(fraction: number) => void> = [];
    const onUpload = vi.fn((_file: File, _group: string | null, onProgress: (fraction: number) => void) => {
      progress.push(onProgress);
      return progress.length === 1 ? first.promise : second.promise;
    });
    renderPage(<ImageLibrary images={[hero, logo]} groups={groups} limit={4} onUpload={onUpload} />);
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }));
    const input = screen.getByTestId('image-upload');

    fireEvent.change(input, { target: { files: [new File(['x'], 'doc.pdf', { type: 'application/pdf' }), png('a.png'), png('b.png')] } });
    expect(await screen.findByRole('progressbar', { name: 'Uploading a.png' })).toHaveAttribute('aria-valuenow', '0');
    expect(toasts.messages).toEqual(['Only 2 more images fit in the library (limit 4).', 'doc.pdf is not a supported image (PNG, JPEG, WEBP, GIF).']);
    expect(onUpload).toHaveBeenCalledWith(expect.any(File), null, expect.any(Function));
    act(() => progress[0]!(0.5));
    expect(screen.getByRole('progressbar', { name: 'Uploading a.png' })).toHaveAttribute('aria-valuenow', '50');

    await choose('Folder', 'Banners');
    fireEvent.change(input, { target: { files: [png('c.png'), png('d.png')] } });
    expect(await screen.findByRole('progressbar', { name: 'Uploading c.png' })).toBeInTheDocument();
    expect(toasts.messages.at(-1)).toBe('Only 1 more image fit in the library (limit 4).');
    expect(onUpload.mock.calls[1]![1]).toBe('Banners');
    expect(screen.getByRole('button', { name: 'Upload' })).toBeDisabled();
    act(() => progress[1]!(0.25));
    expect(screen.getByRole('progressbar', { name: 'Uploading c.png' })).toHaveAttribute('aria-valuenow', '25');
    expect(screen.getByRole('progressbar', { name: 'Uploading a.png' })).toHaveAttribute('aria-valuenow', '50');

    await act(async () => { first.resolve(); second.reject(new Error('quota')); });
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
    expect(toasts.messages).toContain('Uploaded a.png');
    expect(toasts.messages).toContain('Could not upload c.png: quota');
    expect(screen.getByRole('button', { name: 'Upload' })).toBeEnabled();

    const big = png('huge.png');
    Object.defineProperty(big, 'size', { value: 6 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [big] } });
    await waitFor(() => expect(toasts.messages.at(-1)).toBe('huge.png is larger than 5 MB.'));
    toasts.stop();
    expect(onUpload).toHaveBeenCalledTimes(2);
  });

  it('uploads without a limit', async () => {
    const onUpload = vi.fn().mockResolvedValue(undefined);
    renderPage(<ImageLibrary images={[]} onUpload={onUpload} />);
    fireEvent.change(screen.getByTestId('image-upload'), { target: { files: [png('a.png'), png('b.png')] } });
    await waitFor(() => expect(onUpload).toHaveBeenCalledTimes(2));
  });

  const menuProps = () => ({
    onRename: vi.fn().mockResolvedValue(undefined),
    onMove: vi.fn().mockResolvedValue(undefined),
    onReplace: vi.fn().mockResolvedValue(undefined),
    onDelete: vi.fn().mockResolvedValue(undefined),
  });

  it('copies a link from the menu and says when the clipboard is blocked', async () => {
    const toasts = captureToasts();
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Clipboard is blocked'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderPage(<ImageLibrary images={images} groups={groups} {...menuProps()} />);

    await openMenu('Hero');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy link' }));
    await waitFor(() => expect(toasts.messages).toEqual(['Link copied']));
    expect(writeText).toHaveBeenCalledWith(hero.url);
    await openMenu('Hero');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy link' }));
    await waitFor(() => expect(toasts.messages.at(-1)).toBe('Clipboard is blocked'));
    toasts.stop();
  });

  it('renames from the menu, refuses a blank name and cancels', async () => {
    const toasts = captureToasts();
    const props = menuProps();
    renderPage(<ImageLibrary images={images} groups={groups} {...props} />);

    await openMenu('Hero');
    await pick('Rename');
    const dialog = await screen.findByRole('dialog', { name: 'Rename image' });
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue('Hero');
    fireEvent.change(name, { target: { value: '   ' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    expect(await within(dialog).findByText('Enter a name.')).toBeInTheDocument();
    fireEvent.change(name, { target: { value: ' Hero banner ' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(props.onRename).toHaveBeenCalledWith(hero, 'Hero banner');
    expect(toasts.messages.at(-1)).toBe('Image renamed');
    await openMenu('Logo');
    await pick('Rename');
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Rename image' })).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(props.onRename).toHaveBeenCalledTimes(1);
    toasts.stop();
  });

  it('moves to no folder or another folder from the menu and cancels', async () => {
    const toasts = captureToasts();
    const props = menuProps();
    renderPage(<ImageLibrary images={images} groups={groups} {...props} />);

    await openMenu('Hero');
    await pick('Move to folder');
    let dialog = await screen.findByRole('dialog', { name: 'Move Hero' });
    await choose('Folder', 'No folder', dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(props.onMove).toHaveBeenCalledWith(hero, null));
    expect(toasts.messages.at(-1)).toBe('Image moved');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await openMenu('Footer');
    await pick('Move to folder');
    dialog = await screen.findByRole('dialog', { name: 'Move Footer' });
    await choose('Folder', 'Icons', dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(props.onMove).toHaveBeenCalledWith(footer, 'Icons'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await openMenu('Logo');
    await pick('Move to folder');
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Move Logo' })).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(props.onMove).toHaveBeenCalledTimes(2);
    toasts.stop();
  });

  it('replaces and deletes from the menu', async () => {
    const toasts = captureToasts();
    const props = menuProps();
    renderPage(<ImageLibrary images={images} groups={groups} {...props} />);

    const replace = screen.getByTestId('image-replace');
    await openMenu('Hero');
    await pick('Replace');
    fireEvent.change(replace, { target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] } });
    expect(toasts.messages.at(-1)).toBe('a.txt is not a supported image (PNG, JPEG, WEBP, GIF).');
    await openMenu('Hero');
    await pick('Replace');
    const file = png('new-hero.png');
    fireEvent.change(replace, { target: { files: [file] } });
    await waitFor(() => expect(toasts.messages.at(-1)).toBe('Replaced Hero'));
    expect(props.onReplace).toHaveBeenCalledWith(hero, file);

    await openMenu('Logo');
    await pick('Delete');
    const dialog = await screen.findByRole('dialog', { name: 'Delete Logo?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(props.onDelete).not.toHaveBeenCalled();
    await openMenu('Logo');
    await pick('Delete');
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Delete Logo?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(toasts.messages.at(-1)).toBe('Deleted Logo'));
    expect(props.onDelete).toHaveBeenCalledWith(logo);
    toasts.stop();
  });

  it('offers no Move without folders', async () => {
    renderPage(<ImageLibrary images={[logo]} onMove={vi.fn()} />);
    await openMenu('Logo');
    expect(await screen.findByRole('menuitem', { name: 'Copy link' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Move to folder' })).not.toBeInTheDocument();
  });
});
