import { mockApi } from '@dashapp/platform-ui/testing';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fitted, PictureField, type Sent } from './pictures.tsx';

const SEND = 'POST /api/tech/status/abc/screenshots';
const file = (name: string, size = 10, type = 'image/png') => new File([new Uint8Array(size)], name, { type });
const BIG = 300 * 1024;
/** What the canvas answers, one size after the other; null is a canvas that gave up. */
let sizes: Array<number | null> = [];
const drawn: number[] = [];

beforeEach(() => {
  drawn.length = 0;
  vi.stubGlobal('createImageBitmap', (f: File) => (f.type.startsWith('image/') ? Promise.resolve({ width: 3200, height: 1 }) : Promise.reject(new Error('Not a picture'))));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => undefined } as unknown as null);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function toBlob(this: HTMLCanvasElement, done) {
    drawn.push(this.width, this.height);
    const size = sizes.shift();
    done(size === null || size === undefined ? null : new Blob([new Uint8Array(size)], { type: 'image/jpeg' }));
  });
});

describe('Making a picture fit', () => {
  it('leaves a small one as it is', async () => {
    const small = file('a.png');
    expect(await fitted(small)).toBe(small);
    expect(drawn).toEqual([]);
  });

  it('draws a large one smaller until it fits', async () => {
    sizes = [BIG, null, 1000];
    expect((await fitted(file('a.png', BIG))).size).toBe(1000);
    expect(drawn).toEqual([1600, 1, 1200, 1, 900, 1]);
  });

  it('gives up on one that never fits, and on what is no picture', async () => {
    sizes = [BIG, BIG, BIG, BIG, BIG];
    await expect(fitted(file('a.bmp', 10, 'image/bmp'))).rejects.toThrow(/cannot be made small enough/);
    await expect(fitted(file('a.txt', 10, 'text/plain'))).rejects.toThrow('Use a picture, such as a PNG or a JPEG.');
  });
});

describe('Pictures of a report', () => {
  function Field() {
    const [sent, setSent] = useState<Sent[]>([]);
    return <PictureField token="abc" sent={sent} onChange={setSent} />;
  }

  it('sends up to three, takes one back and says what the server refused', async () => {
    let n = 0;
    const api = mockApi({ [SEND]: () => ({ id: `f${n += 1}` }) });
    render(<Field />);
    const choose = vi.spyOn(HTMLInputElement.prototype, 'click');
    await userEvent.click(screen.getByRole('button', { name: 'Add a picture' }));
    expect(choose).toHaveBeenCalled();
    const input = screen.getByLabelText('Choose pictures');
    await userEvent.upload(input, ['a.png', 'b.png', 'c.png', 'd.png'].map((name) => file(name)));
    expect(await screen.findByText('c.png')).toBeInTheDocument();
    expect(screen.queryByText('d.png')).not.toBeInTheDocument();
    expect(api.to(SEND)).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Add a picture' })).toBeDisabled();
    screen.getByText('c.png').closest<HTMLElement>('.MuiChip-root')!.focus();
    await userEvent.keyboard('{Delete}');
    expect(screen.queryByText('c.png')).not.toBeInTheDocument();
    api.set(SEND, { status: 422, body: { error: 'Use a picture of at most 240 KB.' } });
    await userEvent.upload(input, file('e.png'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Use a picture of at most 240 KB.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a picture' })).toBeEnabled());
  });
});
