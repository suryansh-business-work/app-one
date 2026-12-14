import { uploadFile, type FileValue } from '@dashapp/platform-ui';
import { renderPage } from '@dashapp/platform-ui/testing';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { CirclePhotoField, CropDialog, cropRect, CROP_SIZE, photoProblem, PHOTO_MAX_MB } from './CirclePhoto.tsx';

vi.mock('@dashapp/platform-ui', async (importOriginal) => {
  const real = await importOriginal<typeof import('@dashapp/platform-ui')>();
  return { ...real, uploadFile: vi.fn() };
});

/** jsdom loads no images: this one loads (or fails) when the test says so. */
class FakeImage {
  static made: FakeImage[] = [];
  naturalWidth = 800;
  naturalHeight = 400;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  src = '';
  constructor() { FakeImage.made.push(this); }
  async load() { await act(async () => { this.onload?.(); }); }
  async fail() { await act(async () => { this.onerror?.(); }); }
}

const png = (name = 'me.png', size = 1000, type = 'image/png') => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

/** A canvas that draws and answers a blob (or nothing). */
function fakeCanvas({ draw = vi.fn(), blob = new Blob(['y'], { type: 'image/png' }) as Blob | null } = {}) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ drawImage: draw })) as never);
  const toBlob = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'toBlob');
  Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', { configurable: true, writable: true, value(cb: (b: Blob | null) => void) { cb(blob); } });
  onTestFinished(() => { if (toBlob) Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', toBlob); });
  return draw;
}

const createUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
const revokeUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
let revoke: ReturnType<typeof vi.fn>;

beforeEach(() => {
  FakeImage.made = [];
  vi.stubGlobal('Image', FakeImage);
  revoke = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:photo') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revoke });
  vi.mocked(uploadFile).mockReset();
});

afterEach(() => {
  if (createUrl) Object.defineProperty(URL, 'createObjectURL', createUrl); else delete (URL as { createObjectURL?: unknown }).createObjectURL;
  if (revokeUrl) Object.defineProperty(URL, 'revokeObjectURL', revokeUrl); else delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
});

describe('photo rules', () => {
  it('accepts a small PNG or JPEG only', () => {
    expect(photoProblem({ type: 'image/png', size: 10 })).toBeNull();
    expect(photoProblem({ type: 'image/jpeg', size: PHOTO_MAX_MB * 1024 * 1024 })).toBeNull();
    expect(photoProblem({ type: 'image/gif', size: 10 })).toBe('Pick a PNG or JPEG image');
    expect(photoProblem({ type: 'image/png', size: PHOTO_MAX_MB * 1024 * 1024 + 1 })).toBe('The image is larger than 8 MB');
  });

  it('crops the centre at zoom 1 and keeps the frame filled when moved too far', () => {
    expect(cropRect(800, 400, { zoom: 1, x: 0, y: 0 }, 200)).toEqual({ sx: 200, sy: 0, side: 400, x: 0, y: 0 });
    expect(cropRect(800, 400, { zoom: 0.5, x: 1000, y: -1000 }, 200)).toEqual({ sx: 0, sy: 0, side: 400, x: 100, y: 0 });
    expect(cropRect(800, 400, { zoom: 2, x: -1000, y: 0 }, 200)).toEqual({ sx: 600, sy: 100, side: 200, x: -300, y: 0 });
  });
});

describe('CropDialog', () => {
  it('moves and zooms the photo, then hands back the square crop', async () => {
    const draw = fakeCanvas();
    const onDone = vi.fn();
    const onCancel = vi.fn();
    render(<CropDialog file={png()} onCancel={onCancel} onDone={onDone} />);
    const use = screen.getByRole('button', { name: 'Use photo' });
    expect(use).toBeDisabled();
    const preview = screen.getByRole('img', { name: 'Photo crop preview' });
    const zoom = screen.getByRole('slider', { name: 'Zoom' });
    // Before the image loads, the slider still zooms and dragging does nothing.
    fireEvent.change(zoom, { target: { value: 1.5 } });
    expect(zoom).toHaveValue('1.5');
    fireEvent.pointerDown(preview, { clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(preview, { clientX: 10, clientY: 10 });
    fireEvent.pointerUp(preview);

    await FakeImage.made[0]!.load();
    expect(use).toBeEnabled();
    const photo = preview.querySelector('img')!;
    expect(photo).toHaveAttribute('src', 'blob:photo');

    fireEvent.change(zoom, { target: { value: 2 } });
    expect(zoom).toHaveValue('2');
    // Moving without a press does nothing; a drag moves the photo.
    fireEvent.pointerMove(preview, { clientX: 50, clientY: 0 });
    const left = photo.style.left;
    const capture = vi.fn();
    Object.defineProperty(preview, 'setPointerCapture', { configurable: true, value: capture });
    fireEvent.pointerDown(preview, { clientX: 100, clientY: 100, pointerId: 7 });
    expect(capture).toHaveBeenCalledWith(7);
    fireEvent.pointerMove(preview, { clientX: 140, clientY: 100 });
    fireEvent.pointerUp(preview);
    expect(photo.style.left).not.toBe(left);

    await act(async () => { fireEvent.click(use); });
    expect(draw).toHaveBeenCalledWith(expect.anything(), expect.any(Number), expect.any(Number), 200, 200, 0, 0, CROP_SIZE, CROP_SIZE);
    const cropped = onDone.mock.calls[0]![0] as File;
    expect(cropped.name).toBe('me.png');
    expect(cropped.type).toBe('image/png');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('says why a crop failed: no canvas, no blob, or a drawing error', async () => {
    const view = render(<CropDialog file={png()} onCancel={vi.fn()} onDone={vi.fn()} />);
    await FakeImage.made[0]!.load();
    const use = screen.getByRole('button', { name: 'Use photo' });
    await act(async () => { fireEvent.click(use); });
    expect(screen.getByText('This browser cannot crop images')).toBeInTheDocument();

    fakeCanvas({ blob: null });
    await act(async () => { fireEvent.click(use); });
    expect(screen.getByText('The image could not be cropped')).toBeInTheDocument();
    view.unmount();

    fakeCanvas({ draw: vi.fn(() => { throw 'odd'; }) });
    render(<CropDialog file={png()} onCancel={vi.fn()} onDone={vi.fn()} />);
    await FakeImage.made[1]!.load();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Use photo' })); });
    expect(screen.getByText('The image could not be cropped')).toBeInTheDocument();
  });

  it('shows an image that cannot be read, and ignores a load that ends after closing', async () => {
    render(<CropDialog file={png()} onCancel={vi.fn()} onDone={vi.fn()} />);
    await FakeImage.made[0]!.fail();
    expect(screen.getByText('The image could not be read')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use photo' })).toBeDisabled();

    const late = render(<CropDialog file={png()} onCancel={vi.fn()} onDone={vi.fn()} />);
    const lateFail = render(<CropDialog file={png()} onCancel={vi.fn()} onDone={vi.fn()} />);
    late.unmount();
    lateFail.unmount();
    expect(revoke).toHaveBeenCalledWith('blob:photo');
    await FakeImage.made[1]!.load();
    await FakeImage.made[2]!.fail();
  });
});

describe('CirclePhotoField', () => {
  const value: FileValue = { id: 'f1', name: 'me.png', mime: 'image/png', size: 10 };

  it('rejects a wrong file, crops and uploads a good one with progress, then shows it', async () => {
    fakeCanvas();
    let finish: (v: FileValue) => void = () => undefined;
    vi.mocked(uploadFile).mockImplementation((_org, _file, _target, onProgress) => {
      onProgress?.(0.4);
      return new Promise((resolve) => { finish = resolve; });
    });
    const onChange = vi.fn();
    renderPage(<CirclePhotoField org="acme" label="Photo" value={null} onChange={onChange} />);
    expect(screen.getByText(/PNG or JPEG, up to 8 MB/)).toBeInTheDocument();
    const input = screen.getByLabelText('Photo file') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Upload photo' }));
    expect(click).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();

    fireEvent.change(input, { target: { files: [] } });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { files: [png('a.gif', 10, 'image/gif')] } });
    expect(screen.getByText('Pick a PNG or JPEG image')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.change(input, { target: { files: [png()] } });
    expect(screen.getByRole('dialog', { name: 'Crop photo' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.change(input, { target: { files: [png()] } });
    await FakeImage.made.at(-1)!.load();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Use photo' })); });
    expect(uploadFile).toHaveBeenCalledWith('acme', expect.any(File), { module: 'leads', field: 'photo' }, expect.any(Function));
    expect(screen.getByRole('progressbar', { name: 'Upload progress' })).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByRole('button', { name: 'Upload photo' })).toBeDisabled();
    await act(async () => { finish(value); });
    expect(onChange).toHaveBeenCalledWith(value);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByText(/PNG or JPEG, up to 8 MB/)).toBeInTheDocument();
  });

  it('shows a saved photo with Change and Remove, and upload errors', async () => {
    fakeCanvas();
    const onChange = vi.fn();
    renderPage(<CirclePhotoField org="acme" label="Photo" value={value} onChange={onChange} target={{ module: 'people', field: 'avatar' }} error="Photo is required" />);
    expect(screen.getByRole('img', { name: 'Photo' })).toHaveAttribute('src', expect.stringContaining('f1'));
    expect(screen.getByText('Photo is required')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onChange).toHaveBeenCalledWith(null);

    const input = screen.getByLabelText('Photo file');
    const crop = async () => {
      fireEvent.change(input, { target: { files: [png()] } });
      await FakeImage.made.at(-1)!.load();
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Use photo' })); });
    };
    vi.mocked(uploadFile).mockRejectedValueOnce(new Error('Too many uploads'));
    await crop();
    expect(uploadFile).toHaveBeenCalledWith('acme', expect.any(File), { module: 'people', field: 'avatar' }, expect.any(Function));
    expect(screen.getByText('Too many uploads')).toBeInTheDocument();
    vi.mocked(uploadFile).mockRejectedValueOnce('offline');
    await crop();
    expect(screen.getByText('Uploading failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change photo' })).toBeEnabled();
  });
});
