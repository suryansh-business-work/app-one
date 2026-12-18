/**
 * The standard login page (/signin and everything around it): super-admins choose its picture, for light and for dark
 * mode, and the words on the panel over it. Everything else about it stays as it is built.
 */
import { HttpError, parseInput } from '../validate.ts';
import { DEFAULT_SETTINGS, DEFAULT_STANDARD, standardPageSaveSchema, type LoginPanel, type StandardPageSettings } from './loginPageSchemas.ts';
import { IMAGE_PATH, loginPages, readImages, served, stamp, STANDARD, visitorLimit, WITHOUT_IMAGES, writePage, type ImageKind, type LoginPageDoc, type Served } from './loginPageStore.ts';

export type StandardPageView = {
  settings: StandardPageSettings; version: number; imageUrl: string | null; imageDarkUrl: string | null; updatedAt: number | null; updatedBy: string | null;
};

const find = () => loginPages().findOne({ _id: STANDARD }, { projection: WITHOUT_IMAGES });

function look(page: LoginPageDoc | null, base: string): LoginPanel {
  const url = (kind: 'image' | 'imageDark') => (page?.[kind] ? `${base}/${IMAGE_PATH[kind]}?v=${stamp(page)}` : null);
  return {
    imageUrl: url('image'), imageDarkUrl: url('imageDark'), imageAlt: page?.imageAlt ?? '', imageSide: page?.imageSide ?? DEFAULT_STANDARD.imageSide,
    panelTitle: page?.panelTitle ?? '', panelText: page?.panelText ?? '',
  };
}

export async function getStandardPage(): Promise<StandardPageView> {
  const page = await find();
  const { imageUrl, imageDarkUrl, ...settings } = look(page, '/api/platform/login-page');
  return { settings, version: page?.version ?? 0, imageUrl, imageDarkUrl, updatedAt: page?.updatedAt.getTime() ?? null, updatedBy: page?.updatedBy ?? null };
}

export async function saveStandardPage(body: unknown, actor: string): Promise<StandardPageView> {
  const { version, image, imageDark, ...input } = parseInput(standardPageSaveSchema, body);
  const { heading, text, brandColor, support, showSignUp } = DEFAULT_SETTINGS;
  await writePage(STANDARD, version, { heading, text, brandColor, support, showSignUp, enabled: false, slug: null, ...input, ...readImages({ image, imageDark }), updatedBy: actor });
  return getStandardPage();
}

/** Back to the built-in look. */
export async function resetStandardPage(): Promise<StandardPageView> {
  await loginPages().deleteOne({ _id: STANDARD });
  return getStandardPage();
}

/** For the setup and for visitors alike: there is nothing about this page that only an administrator may see. */
export async function standardPageImage(kind: ImageKind): Promise<Served> {
  const image = (await loginPages().findOne({ _id: STANDARD }, { projection: { [kind]: 1 } }))?.[kind];
  if (!image) throw new HttpError(404, 'Not found');
  return served(image);
}

export async function publicStandardPage(ip: string): Promise<LoginPanel> {
  visitorLimit(ip);
  return look(await find(), '/api/login-page');
}

export async function publicStandardPageImage(kind: ImageKind, ip: string): Promise<Served> {
  visitorLimit(ip);
  return standardPageImage(kind);
}
