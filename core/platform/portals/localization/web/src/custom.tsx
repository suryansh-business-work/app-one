import type { CustomSections } from '@dashapp/platform-ui';
import { Languages } from './Languages.tsx';
import { Progress } from './Progress.tsx';
import { Texts } from './Texts.tsx';
import { Wording } from './Wording.tsx';

/** Pages for the `custom` sections in portal.json, and the portal's own overview. */
export const custom: CustomSections = {
  overview: Progress,
  texts: Texts,
  wording: Wording,
  languages: Languages,
};
