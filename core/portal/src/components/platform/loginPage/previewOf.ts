import { loginPageSchema, type LoginPageSettings, type LoginPanel, type PublicLoginPage, type StandardPageSettings } from '../../../../server/platform/loginPageSchemas.ts';
import type { LoginPageView } from '../../../../server/platform/loginPages.ts';
import type { ImageName } from './useSetupForm.ts';

/** People type and read an email address; the server keeps it as a mailto: link. */
export const toForm = (settings: LoginPageSettings): LoginPageSettings => ({ ...settings, support: settings.support.replace(/^mailto:/, '') });

/** The pictures as picked: undefined keeps the saved one, null removes it. */
type Images = Partial<Record<ImageName, { url: string } | null | undefined>>;
const pick = (change: { url: string } | null | undefined, saved: string | null) => (change === undefined ? saved : (change?.url ?? null));

/** The picture side as it would show right now. */
export function panelOf(view: { imageUrl: string | null; imageDarkUrl: string | null }, values: StandardPageSettings, images: Images): LoginPanel {
  return {
    imageUrl: pick(images.image, view.imageUrl), imageDarkUrl: pick(images.imageDark, view.imageDarkUrl), imageAlt: values.imageAlt.trim(), imageSide: values.imageSide,
    panelTitle: values.panelTitle.trim(), panelText: values.panelText.trim(),
  };
}

/** What the page would show right now. A colour or contact that is not valid yet is left as it was saved, or left out. */
export function previewOf(view: Pick<LoginPageView, 'org' | 'settings' | 'imageUrl' | 'imageDarkUrl' | 'logoUrl'>, values: LoginPageSettings, images: Images): PublicLoginPage {
  const valid = (change: Partial<LoginPageSettings>) => loginPageSchema.safeParse({ ...view.settings, enabled: false, slug: '', ...change });
  const color = valid({ brandColor: values.brandColor });
  const support = valid({ support: values.support });
  return {
    ...panelOf(view, values, images),
    name: view.org.name, heading: values.heading.trim(), text: values.text.trim(), showSignUp: values.showSignUp,
    brandColor: color.success ? color.data.brandColor : view.settings.brandColor,
    support: support.success ? support.data.support : '',
    logoUrl: pick(images.logo, view.logoUrl) ?? view.org.logoUrl, termsUrl: view.org.termsUrl, privacyUrl: view.org.privacyUrl,
  };
}
