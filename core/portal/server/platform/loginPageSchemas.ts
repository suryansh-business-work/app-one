/**
 * Rules of the login pages (each organization's own, and the standard one), shared by the server and the setup form. Depends only on Zod (and
 * validate.ts, which does too), so the browser can import it.
 */
import { z } from 'zod';
import { toSlug } from '../validate.ts';

export const LOGIN_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
/** Two of these and a logo, as base64, must fit in one request (3 MB in http.ts, 4 MB in nginx). */
export const LOGIN_IMAGE_MAX_BYTES = 900 * 1024;
export const LOGIN_LOGO_MAX_BYTES = 256 * 1024;

export const IMAGE_SIDES = ['left', 'right', 'full'] as const;
export type ImageSide = (typeof IMAGE_SIDES)[number];

export const LINK_MIN = 3;
export const LINK_MAX = 40;

/** Words that would read as a page of DashApp itself. Anything with "dashapp" in it is refused too. */
const RESERVED = new Set([
  'about', 'account', 'accounts', 'admin', 'administrator', 'api', 'app', 'apps', 'assets', 'auth', 'billing', 'default',
  'example', 'forgot', 'help', 'home', 'invite', 'login', 'logout', 'mail', 'new', 'null', 'official', 'organization',
  'organizations', 'password', 'platform', 'portal', 'portals', 'privacy', 'profile', 'public', 'reset', 'root',
  'security', 'settings', 'signin', 'sign-in', 'signout', 'sign-out', 'signup', 'sign-up', 'sso', 'static', 'status',
  'super-admin', 'superadmin', 'support', 'system', 'terms', 'test', 'undefined', 'verify', 'www',
]);

export const isReservedLink = (slug: string): boolean => RESERVED.has(slug) || slug.includes('dashapp');

export const linkSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(LINK_MIN, `Use at least ${LINK_MIN} characters`)
  .max(LINK_MAX, `Use at most ${LINK_MAX} characters`)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, digits and single dashes between them')
  .refine((slug) => !isReservedLink(slug), 'This word is reserved. Choose another');

/** A link from the organization's name; `attempt` 2, 3, … adds a number for when the plain one is taken. */
export function linkFromName(name: string, attempt = 1): string {
  const cut = (value: string, length: number) => value.slice(0, length).replace(/-+$/, '');
  let base = cut(toSlug(name), LINK_MAX);
  if (base.length < LINK_MIN || isReservedLink(base)) base = cut(`${base.replaceAll('dashapp', '').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '') || 'our'}-team`, LINK_MAX);
  const suffix = attempt > 1 ? `-${attempt}` : '';
  return `${cut(base, LINK_MAX - suffix.length)}${suffix}`;
}

// ── Colour ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const HEX = /^#[0-9a-f]{6}$/;

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two #rrggbb colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/**
 * The text colour on a brand colour: white when it reaches 4.5:1, otherwise black. One of the two always does (the
 * worst case is 4.58:1), so every brand colour gives a readable button.
 */
export function textOn(color: string): '#ffffff' | '#000000' {
  return contrast(color, '#ffffff') >= 4.5 ? '#ffffff' : '#000000';
}

/**
 * The frosted panel over the picture. People choose any picture, so the panel itself must keep its text readable: it
 * is opaque enough for 4.5:1 on the worst backdrop (black under the light panel, white under the dark one; blurring a
 * picture never leaves that range). loginPageSchemas.test.ts does the sum.
 */
export const PANEL = {
  light: { color: '#ffffff', opacity: 0.72, title: '#121016', text: '#3a3642', border: 'rgba(255, 255, 255, 0.65)' },
  dark: { color: '#121016', opacity: 0.72, title: '#ffffff', text: '#dcd8e2', border: 'rgba(255, 255, 255, 0.18)' },
} as const;

/** What a colour of this opacity looks like over a backdrop. */
export function over(color: string, opacity: number, backdrop: string): string {
  const mix = (i: number) => Math.round(Number.parseInt(color.slice(i, i + 2), 16) * opacity + Number.parseInt(backdrop.slice(i, i + 2), 16) * (1 - opacity));
  return `#${[1, 3, 5].map((i) => mix(i).toString(16).padStart(2, '0')).join('')}`;
}

// ── Support contact ──────────────────────────────────────────────────────────────────────────────────────────────────

const email = z.email();

/** '' or a mailto: address without extra headers, or an https link without a user name in it. */
function isSupportTarget(value: string): boolean {
  if (value === '') return true;
  if (value.startsWith('mailto:')) return email.safeParse(value.slice('mailto:'.length)).success;
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.');
}

/** What people read for a support link: the email address, or the site's name. */
export function supportLabel(target: string): string {
  if (target.startsWith('mailto:')) return target.slice('mailto:'.length);
  return URL.canParse(target) ? new URL(target).hostname.replace(/^www\./, '') : target;
}

// ── The settings ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const PANEL_TITLE_MAX = 60;
export const PANEL_TEXT_MAX = 140;

/** The picture side of the page: the same for an organization's page and the standard one. */
const panelShape = {
  imageAlt: z.string().trim().max(160, 'Use 160 characters or fewer'),
  imageSide: z.enum(IMAGE_SIDES),
  /** On the frosted panel over the picture; empty shows the organization's name, or the standard words. */
  panelTitle: z.string().trim().max(PANEL_TITLE_MAX, `Use ${PANEL_TITLE_MAX} characters or fewer`),
  panelText: z.string().trim().max(PANEL_TEXT_MAX, `Use ${PANEL_TEXT_MAX} characters or fewer`),
};

const fields = z.object({
  enabled: z.boolean(),
  /** The part after /login/; '' until a link is created. */
  slug: z.union([z.literal(''), linkSlugSchema], { error: 'Enter a link' }),
  heading: z.string().trim().max(80, 'Use 80 characters or fewer'),
  text: z.string().trim().max(300, 'Use 300 characters or fewer'),
  ...panelShape,
  brandColor: z.string().trim().toLowerCase().regex(HEX, 'Use a colour such as #4a1fb8'),
  /** A typed email address becomes mailto:. */
  support: z.string().trim().max(300, 'Use 300 characters or fewer')
    .transform((value) => (email.safeParse(value).success ? `mailto:${value}` : value))
    .refine(isSupportTarget, 'Enter an email address or a link that starts with https://'),
  /** Show "Create an account" for invited people. Email and password sign-in is always there. */
  showSignUp: z.boolean(),
});

const linkWhenOn = {
  check: (value: { enabled: boolean; slug: string }) => !value.enabled || value.slug !== '',
  params: { path: ['slug'], message: 'Create the link before you switch the page on' },
};

export const loginPageSchema = fields.refine(linkWhenOn.check, linkWhenOn.params);
export type LoginPageSettings = z.infer<typeof fields>;

const file = (maxBytes: number) =>
  z.object({ mime: z.enum(LOGIN_IMAGE_TYPES, 'Use a PNG, JPEG or WebP image'), data: z.string().max(Math.ceil(maxBytes / 3) * 4 + 4, 'The image is too large') });

/** Images in a save: left out: keep, null: remove. Without a dark one, the light one is used in both themes. */
const pictures = {
  version: z.number().int().min(0),
  image: file(LOGIN_IMAGE_MAX_BYTES).nullable().optional(),
  imageDark: file(LOGIN_IMAGE_MAX_BYTES).nullable().optional(),
};

/** What the form sends: the settings, the version it was loaded with, and the images. */
export const loginPageSaveSchema = fields
  .extend({ ...pictures, logo: file(LOGIN_LOGO_MAX_BYTES).nullable().optional() })
  .refine(linkWhenOn.check, linkWhenOn.params);

const DEFAULT_PANEL = { imageAlt: '', imageSide: 'left', panelTitle: '', panelText: '' } as const;

export const DEFAULT_SETTINGS: LoginPageSettings = {
  enabled: false, slug: '', heading: '', text: '', ...DEFAULT_PANEL, brandColor: '#4a1fb8', support: '', showSignUp: true,
};

// ── One portal's own look on that page (portalLooks.ts) ──────────────────────────────────────────────────────────────

/** Empty fields fall back to the organization's page. */
export const portalLookSchema = z.object({
  heading: fields.shape.heading, text: fields.shape.text, panelTitle: panelShape.panelTitle, panelText: panelShape.panelText, imageAlt: panelShape.imageAlt,
  brandColor: z.union([z.literal(''), fields.shape.brandColor], { error: 'Use a colour such as #4a1fb8' }),
});
export type PortalLookSettings = z.infer<typeof portalLookSchema>;
export const portalLookSaveSchema = portalLookSchema.extend({ version: pictures.version, image: pictures.image });
export const EMPTY_LOOK: PortalLookSettings = { heading: '', text: '', panelTitle: '', panelText: '', imageAlt: '', brandColor: '' };

// ── The standard page (/signin), set by super-admins ─────────────────────────────────────────────────────────────────

export const standardPageSchema = z.object(panelShape);
export type StandardPageSettings = z.infer<typeof standardPageSchema>;
export const standardPageSaveSchema = standardPageSchema.extend(pictures);
export const DEFAULT_STANDARD: StandardPageSettings = DEFAULT_PANEL;

/** The words on the standard page's panel until a super-admin writes others. */
export const STANDARD_PANEL = {
  title: 'One sign-in for every portal.',
  text: 'CRM, HR, finance, support and the rest of your organization open with the same account.',
};

/** The picture side as the page draws it. */
export type LoginPanel = { imageUrl: string | null; imageDarkUrl: string | null; imageAlt: string; imageSide: ImageSide; panelTitle: string; panelText: string };

/** What a visitor of /login/<slug> gets: only what the page shows. */
export type PublicLoginPage = LoginPanel & {
  name: string; heading: string; text: string; brandColor: string; logoUrl: string | null; support: string; showSignUp: boolean;
  /** The organization's own pages, or '' (legalLinks.ts). */
  termsUrl: string; privacyUrl: string;
};
