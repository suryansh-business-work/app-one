import { drawing } from './test/fixtures.ts';
import { canEdit, cutOf, draw, nameFor, render, resultSize, shrink, shrinkOnce, turned, WHOLE, type Edit } from './images.ts';

const edit = (change: Partial<Edit> = {}): Edit => ({ turns: 0, cut: WHOLE, width: 200, type: 'image/png', quality: 80, ...change });
const png = (size = 100, type = 'image/png') => new File(['y'.repeat(size)], 'shop.front.png', { type });
const rules = { compressImages: true, shrinkTo: 200, imageQuality: 70, convertTo: 'same' };

test('a cut keeps its shape inside the picture', () => {
  expect(cutOf({ width: 400, height: 200 }, 1, 1, { x: 0.5, y: 0.5 })).toEqual({ w: 0.5, h: 1, x: 0.25, y: 0 });
  expect(cutOf({ width: 200, height: 400 }, 1, 0.5, { x: 1, y: 0 })).toEqual({ w: 0.5, h: 0.25, x: 0.5, y: 0 });
});

test('sizes and names follow the edit', () => {
  expect(turned({ width: 4, height: 2 }, 1)).toEqual({ width: 2, height: 4 });
  expect(resultSize({ width: 400, height: 200 }, edit())).toEqual({ width: 200, height: 100 });
  expect(resultSize({ width: 400, height: 200 }, edit({ turns: 1 }))).toEqual({ width: 200, height: 400 });
  expect(nameFor('shop.front.png', 'image/jpeg')).toBe('shop.front.jpg');
  expect(nameFor('scan', 'image/webp')).toBe('scan.webp');
  expect(canEdit('image/gif')).toBe(false);
});

test('drawing turns and cuts, and a JPG gets a white ground', () => {
  const { ctx, source } = drawing();
  const canvas = document.createElement('canvas');
  draw(canvas, source, edit({ turns: 1, cut: { x: 0.5, y: 0, w: 0.5, h: 0.5 }, width: 100, type: 'image/jpeg' }));
  expect([canvas.width, canvas.height]).toEqual([100, 200]);
  expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 100, 200);
  expect(ctx.scale).toHaveBeenCalledWith(1, 1);
  expect(ctx.translate).toHaveBeenCalledWith(0, 200);
  expect(ctx.rotate).toHaveBeenCalledWith(Math.PI / 2);
  expect(ctx.drawImage).toHaveBeenCalledWith(source, -200, -100);
});

test('a browser that cannot draw or write the type says so', async () => {
  const { source } = drawing({ writes: 'image/png' });
  await expect(render(source, edit({ type: 'image/webp' }))).rejects.toThrow('cannot save that type');
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
  await expect(render(source, edit())).rejects.toThrow('cannot edit pictures');
});

test('pictures shrink as the rules say', async () => {
  const { toBlob, source } = drawing();
  const small = await shrink(png(), rules);
  expect(small.saved).toBe(90);
  expect([small.file.name, small.file.type, small.file.size]).toEqual(['shop.front.png', 'image/png', 10]);
  expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png', 0.7);
  expect(source.close).toHaveBeenCalled();
  expect((await shrink(png(), { ...rules, convertTo: 'webp' })).file.name).toBe('shop.front.webp');
});

test('the same picture and rules give the very same file', async () => {
  const { toBlob } = drawing();
  const picture = png();
  const first = await shrinkOnce(picture, rules);
  expect((await shrinkOnce(picture, rules)).file).toBe(first.file);
  expect(toBlob).toHaveBeenCalledTimes(1);
  expect((await shrinkOnce(picture, { ...rules, compressImages: false })).file).toBe(picture);
});

test('a file that would not get smaller, is no picture or cannot be read is sent as it is', async () => {
  drawing();
  const tiny = png(5);
  expect((await shrink(tiny, rules)).file).toBe(tiny);
  const gif = png(100, 'image/gif');
  expect((await shrink(gif, rules)).file).toBe(gif);
  const same = png();
  expect((await shrink(same, { ...rules, compressImages: false })).file).toBe(same);
  vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('bad'); }));
  expect((await shrink(same, rules)).file).toBe(same);
});
