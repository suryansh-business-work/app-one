import { MongoServerError } from 'mongodb';
import { getDb } from '../db.ts';
import { requestLimit } from '../rateLimit.ts';
import { HttpError } from '../validate.ts';
import { readImage, type StoredImage } from './imageFile.ts';
import { LOGIN_IMAGE_MAX_BYTES, LOGIN_LOGO_MAX_BYTES, type ImageSide } from './loginPageSchemas.ts';

/**
 * A login page. `_id` is the organization's slug, or STANDARD for the page everyone else sees; `slug` is the part after
 * /login/ (unique). Pages saved before the panel and the dark picture existed do not have them.
 */
export type LoginPageDoc = {
  _id: string; slug: string | null; enabled: boolean; heading: string; text: string; imageAlt: string; imageSide: ImageSide;
  panelTitle?: string; panelText?: string; brandColor: string; support: string; showSignUp: boolean;
  image: StoredImage | null; imageDark?: StoredImage | null; logo: StoredImage | null;
  /** Portals send signed-out visitors of the organization here (portalLooks.ts). */
  fromPortals?: boolean;
  version: number; createdAt: Date; updatedAt: Date; updatedBy: string;
};

/** No organization can have this address. */
export const STANDARD = '@standard';

export const loginPages = () => getDb().collection<LoginPageDoc>('platformLoginPages');

/** Changes with every save, also after a reset, so a cached picture is never shown for a new one. */
export const stamp = (page: Pick<LoginPageDoc, 'updatedAt'>): string => page.updatedAt.getTime().toString(36);

export const WITHOUT_IMAGES = { 'image.data': 0, 'imageDark.data': 0, 'logo.data': 0 } as const;

// ── Images ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export type ImageKind = 'image' | 'imageDark' | 'logo';
/** The last part of an image's address. */
export const IMAGE_PATH: Record<ImageKind, string> = { image: 'image', imageDark: 'image-dark', logo: 'logo' };
export const kindOf = (path: string | undefined): ImageKind => (path === 'logo' ? 'logo' : path === 'image-dark' ? 'imageDark' : 'image');

export type Served = { mime: string; bytes: Buffer };
export const served = (image: StoredImage): Served => ({ mime: image.mime, bytes: Buffer.from(image.data.buffer) });

type Upload = { mime: string; data: string } | null | undefined;

/** The images of a save, checked: only the ones that change. */
export function readImages(input: Partial<Record<ImageKind, Upload>>): Partial<Record<ImageKind, StoredImage | null>> {
  const files: Partial<Record<ImageKind, StoredImage | null>> = {};
  for (const kind of ['image', 'imageDark', 'logo'] as const) {
    const upload = input[kind];
    if (upload === undefined) continue;
    const [maxBytes, wrong] = kind === 'logo' ? [LOGIN_LOGO_MAX_BYTES, 'Use a PNG, JPEG or WebP logo up to 256 KB'] as const : [LOGIN_IMAGE_MAX_BYTES, 'Use a PNG, JPEG or WebP image up to 900 KB'] as const;
    files[kind] = upload && readImage(upload, maxBytes, wrong, `${kind}: `);
  }
  return files;
}

// ── Saving ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const STALE = 'Someone else changed this login page. Reload and try again.';

/** Writes over the version the person saw (0: none yet), or answers 409. */
export async function writePage(id: string, version: number, set: Omit<LoginPageDoc, '_id' | 'version' | 'createdAt' | 'updatedAt' | 'image' | 'logo'> & Partial<LoginPageDoc>): Promise<void> {
  const now = new Date();
  try {
    if (version === 0) {
      await loginPages().insertOne({ image: null, imageDark: null, logo: null, ...set, _id: id, version: 1, createdAt: now, updatedAt: now });
    } else if (!(await loginPages().findOneAndUpdate({ _id: id, version }, { $set: { ...set, updatedAt: now }, $inc: { version: 1 } }, { projection: { _id: 1 } }))) {
      throw new HttpError(409, STALE);
    }
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
    // The unique index decides when two organizations take the same link at once.
    const link = 'slug' in ((error.keyPattern as object | undefined) ?? {});
    throw new HttpError(409, link ? 'slug: This link is already used. Choose another' : STALE);
  }
}

/** Visitors who are not signed in, for every public login page together, per IP address. */
export const visitorLimit = requestLimit(300, 60_000);
