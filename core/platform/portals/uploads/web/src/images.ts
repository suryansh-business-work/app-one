/**
 * Picture tools that run in the browser: turn, crop, resize, convert and compress. A picture is decoded once; every
 * change is drawn again from it, so trying things out never loses quality.
 */
/** A part of a picture, as fractions (0–1) of its width and height. */
export type Cut = { x: number; y: number; w: number; h: number };
export type Edit = {
  /** Quarter turns to the right, 0–3. */
  turns: number;
  /** The part that stays, of the turned picture. */
  cut: Cut;
  /** The width of the result in pixels; its height follows. */
  width: number;
  type: string;
  /** 1–100; PNG has no quality. */
  quality: number;
};
export type Size = { width: number; height: number };
export type Shrunk = { file: File; saved: number };
export type ShrinkRules = { compressImages?: unknown; imageQuality?: unknown; shrinkTo?: unknown; convertTo?: unknown };

export const WHOLE: Cut = { x: 0, y: 0, w: 1, h: 1 };
export const TYPES = [
  { value: 'image/jpeg', label: 'JPG', ext: 'jpg' },
  { value: 'image/png', label: 'PNG', ext: 'png' },
  { value: 'image/webp', label: 'WebP', ext: 'webp' },
] as const;
/** The types the tools can open and write again. A GIF would lose its movement. */
export const canEdit = (mime: string) => TYPES.some((t) => t.value === mime);

export const turned = ({ width, height }: Size, turns: number): Size => (turns % 2 ? { width: height, height: width } : { width, height });
const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);

/** The largest part of shape `ratio` (width ÷ height) a picture has, `zoom` (0–1) of it, around the point `at`. */
export function cutOf(size: Size, ratio: number, zoom: number, at: { x: number; y: number }): Cut {
  const own = size.width / size.height;
  const w = Math.min(1, ratio / own) * zoom;
  const h = Math.min(1, own / ratio) * zoom;
  return { w, h, x: clamp(at.x - w / 2, 0, 1 - w), y: clamp(at.y - h / 2, 0, 1 - h) };
}

/** The size in pixels an edit gives. */
export function resultSize(source: Size, { turns, cut, width }: Pick<Edit, 'turns' | 'cut' | 'width'>): Size {
  const t = turned(source, turns);
  return { width, height: Math.max(1, Math.round((width * cut.h * t.height) / (cut.w * t.width))) };
}

/** `photo.png` as a JPG is `photo.jpg`. */
export function nameFor(name: string, type: string): string {
  const ext = TYPES.find((t) => t.value === type)!.ext;
  return `${name.replace(/\.[^./\\]+$/, '')}.${ext}`;
}

/** Draws `source` with `edit` on `canvas`. */
export function draw(canvas: HTMLCanvasElement, source: ImageBitmap, edit: Edit): void {
  const size = resultSize(source, edit);
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot edit pictures.');
  ctx.imageSmoothingQuality = 'high';
  if (edit.type === 'image/jpeg') {
    // JPG has no see-through parts: they become white instead of black.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size.width, size.height);
  }
  const t = turned(source, edit.turns);
  ctx.scale(size.width / (edit.cut.w * t.width), size.height / (edit.cut.h * t.height));
  ctx.translate(t.width / 2 - edit.cut.x * t.width, t.height / 2 - edit.cut.y * t.height);
  ctx.rotate((edit.turns * Math.PI) / 2);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
}

/** The edited picture as bytes. */
export async function render(source: ImageBitmap, edit: Edit): Promise<Blob> {
  const canvas = document.createElement('canvas');
  draw(canvas, source, edit);
  const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, edit.type, edit.quality / 100); });
  // A browser that cannot write a type quietly gives a PNG.
  if (blob?.type !== edit.type) throw new Error('This browser cannot save that type of picture. Choose another one.');
  return blob;
}

/**
 * A picture made smaller as the organization's rules say, before it is sent: at most `shrinkTo` pixels, in the type
 * and quality they ask for. Anything else, or a picture that would not get smaller, is sent as it is.
 */
export async function shrink(file: File, rules: ShrinkRules): Promise<Shrunk> {
  const same = { file, saved: 0 };
  if (!rules.compressImages || !canEdit(file.type)) return same;
  const convert = rules.convertTo === 'same' ? undefined : TYPES.find((t) => t.ext === rules.convertTo);
  const type = convert?.value ?? file.type;
  try {
    const source = await createImageBitmap(file);
    const scale = Math.min(1, Number(rules.shrinkTo) / Math.max(source.width, source.height));
    const blob = await render(source, { turns: 0, cut: WHOLE, width: Math.max(1, Math.round(source.width * scale)), type, quality: Number(rules.imageQuality) });
    source.close();
    if (blob.size >= file.size && type === file.type) return same;
    return { file: new File([blob], nameFor(file.name, type), { type }), saved: file.size - blob.size };
  } catch {
    // Not a picture this browser can open: the server looks at it.
    return same;
  }
}

const made = new WeakMap<File, { how: string; result: Promise<Shrunk> }>();
/** `shrink`, once per picture and rules: an upload that goes on after a failure must send the very same bytes. */
export function shrinkOnce(file: File, rules: ShrinkRules): Promise<Shrunk> {
  const how = JSON.stringify([rules.compressImages, rules.imageQuality, rules.shrinkTo, rules.convertTo]);
  const before = made.get(file);
  if (before?.how === how) return before.result;
  const result = shrink(file, rules);
  made.set(file, { how, result });
  return result;
}
