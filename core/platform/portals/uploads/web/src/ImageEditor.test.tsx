import { mockApi } from '@dashapp/platform-ui/testing';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ImageEditor } from './ImageEditor.tsx';
import { click, drawing, LIB, photo, pick, rules, show, type } from './test/fixtures.ts';

const UP = `${LIB}/uploads`;
async function open(size = {}) {
  const drawn = drawing(size);
  const api = mockApi({
    [`GET ${LIB}/rules`]: rules(), [`GET ${LIB}/files/p1/content`]: () => new Response(new Blob(['x'])),
    [`POST ${UP}`]: { id: 'u1', partSize: 99, parts: 1 }, [`PUT ${UP}/u1/parts/0`]: { status: 204 }, [`POST ${UP}/u1/finish`]: photo({ id: 'n1' }),
  });
  const onSaved = vi.fn();
  show(<ImageEditor file={photo()} onClose={vi.fn()} onSaved={onSaved} />);
  await screen.findByRole('button', { name: 'Turn right' });
  return { ...drawn, api, onSaved };
}
const status = () => screen.getByRole('status');
const slide = (name: string, value: number) => fireEvent.change(screen.getByRole('slider', { name }), { target: { value } });
const cut = () => screen.getByTestId('cut').style;

test('crops to a preset, moves the part and saves a new version', async () => {
  const { api, onSaved } = await open();
  expect(status()).toHaveTextContent('400 × 200 pixels, working it out…');
  await waitFor(() => expect(status()).toHaveTextContent('10 B (now 4 MB)'));
  expect(screen.queryByText(/Drag on the picture/)).toBeNull();
  fireEvent.pointerDown(screen.getByTestId('cut-area'), { buttons: 1, clientX: 0, clientY: 0 });
  expect(cut().width).toBe('100%');

  await pick('Crop to', 'Square (100 × 100)');
  expect(status()).toHaveTextContent('100 × 100 pixels');
  expect([cut().left, cut().width]).toEqual(['25%', '50%']);
  vi.spyOn(screen.getByTestId('cut-area'), 'getBoundingClientRect').mockReturnValue({ left: 10, top: 10, width: 200, height: 100 } as DOMRect);
  fireEvent.pointerMove(screen.getByTestId('cut-area'), { buttons: 0, clientX: 210, clientY: 10 });
  expect(cut().left).toBe('25%');
  fireEvent.pointerMove(screen.getByTestId('cut-area'), { buttons: 1, clientX: 210, clientY: 10 });
  expect(cut().left).toBe('50%');
  slide('From the left', 0);
  slide('From the top', 50);
  expect(cut().left).toBe('0%');
  slide('Size of the part', 50);
  expect([cut().width, status().textContent]).toEqual(['25%', expect.stringContaining('50 × 50 pixels')]);

  await waitFor(() => expect(screen.getByRole('button', { name: 'Save new version' })).toBeEnabled());
  click('Save new version');
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith('n1'));
  expect(api.to(`POST ${UP}`)[0]!.body).toEqual({ name: 'shop.png', size: 10, replace: 'p1', edit: true });
});

test('a preset larger than the picture is not blown up, and a free shape has its own height', async () => {
  await open();
  await pick('Crop to', 'Huge (8000 × 4000)');
  expect(status()).toHaveTextContent('400 × 200 pixels');
  await pick('Crop to', 'Free shape');
  slide('Width of the part', 50);
  slide('Height of the part', 25);
  expect([cut().width, cut().height]).toEqual(['50%', '25%']);
  expect(status()).toHaveTextContent('200 × 50 pixels');
  await pick('Crop to', 'Whole picture');
  expect(status()).toHaveTextContent('400 × 200 pixels');
});

test('turns, resizes, converts, compresses and saves a copy', async () => {
  const { api, toBlob, onSaved } = await open();
  click('Turn right');
  expect(status()).toHaveTextContent('200 × 400 pixels');
  type('Width (pixels)', '900');
  expect(screen.getByText(/Wider than the picture \(200 pixels\)/)).toBeInTheDocument();
  type('Width (pixels)', '100');
  expect(screen.getByText('The height follows: 200 pixels.')).toBeInTheDocument();
  expect(screen.queryByRole('slider', { name: 'Quality' })).toBeNull();
  await pick('Save as', 'JPG');
  slide('Quality', 40);
  fireEvent.click(screen.getByRole('switch', { name: 'Save as a copy' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save a copy' })).toBeEnabled());
  expect(toBlob).toHaveBeenLastCalledWith(expect.any(Function), 'image/jpeg', 0.4);
  click('Save a copy');
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(api.to(`POST ${UP}`)[0]!.body).toEqual({ name: 'shop (edited).jpg', size: 10, folder: 'd1', visibility: 'team' });
});

test('a browser that cannot write the picture says so', async () => {
  await open({ writes: 'image/gif' });
  expect(await screen.findByText(/cannot save that type/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save new version' })).toBeDisabled();
});

test('a browser without a canvas says so', async () => {
  const { source } = drawing();
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
  vi.stubGlobal('createImageBitmap', async () => source);
  mockApi({ [`GET ${LIB}/rules`]: rules(), [`GET ${LIB}/files/p1/content`]: () => new Response(new Blob(['x'])) });
  show(<ImageEditor file={photo()} onClose={vi.fn()} onSaved={vi.fn()} />);
  expect(await screen.findByText('This browser cannot edit pictures.')).toBeInTheDocument();
});

test('a picture that cannot be opened', async () => {
  mockApi({ [`GET ${LIB}/rules`]: rules() });
  show(<ImageEditor file={photo()} onClose={vi.fn()} onSaved={vi.fn()} />);
  expect(screen.getByRole('status')).toHaveTextContent('Opening the picture…');
  expect(await screen.findByText('This picture could not be opened.')).toBeInTheDocument();
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('what was worked out before the last change is thrown away', async () => {
  const { toBlob } = await open();
  await waitFor(() => expect(status()).toHaveTextContent('10 B'));
  let late: (blob: Blob) => void = () => undefined;
  toBlob.mockImplementationOnce((done) => { late = done; });
  toBlob.mockClear();
  type('Width (pixels)', '300');
  await waitFor(() => expect(toBlob).toHaveBeenCalledTimes(1));
  type('Width (pixels)', '200');
  await act(async () => late(new Blob(['x'.repeat(77)], { type: 'image/png' })));
  expect(status()).toHaveTextContent('working it out…');
  await waitFor(() => expect(status()).toHaveTextContent('10 B'));
});
