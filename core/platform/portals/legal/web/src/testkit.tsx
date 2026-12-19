/** Stand-ins for what jsdom lacks: a canvas, reading a picture, and the rich text editor's layout. */
import type { ReactNode } from 'react';
import { vi } from 'vitest';

/** The editor as a plain text box holding the HTML. */
export const PlainEditor = ({ label, value, onChange, helperText }: { label: string; value: string; onChange: (html: string) => void; helperText?: ReactNode }) => (
  <label>{label}<textarea aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} /><span>{helperText}</span></label>
);

export const png = (size = 10) => new File([new Uint8Array(size)], 'sig.png', { type: 'image/png' });

/** A canvas whose pen records what it draws and whose image is `blob`; null is a browser that makes none. */
export function fakeCanvas(blob: Blob | null = new Blob(['jpg'], { type: 'image/jpeg' })) {
  const pen = {
    fillRect: vi.fn(), fillText: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done: BlobCallback) => done(blob));
  return pen;
}

/** Pictures can be read: as `size`, or not at all when null. */
export function fakePictures(size: { width: number; height: number } | null = { width: 1040, height: 160 }) {
  vi.stubGlobal('createImageBitmap', size ? vi.fn().mockResolvedValue(size) : vi.fn().mockRejectedValue(new Error('broken')));
}
