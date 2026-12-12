import type { CustomSections } from '@dashapp/platform-ui';
import { Newsletter } from './audience/Newsletter.tsx';
import { Submissions } from './audience/Submissions.tsx';
import { Applications } from './careers/Applications.tsx';
import { Careers } from './careers/Careers.tsx';
import { CareerSettings } from './careers/CareerSettings.tsx';
import { ErrorPages } from './sites/ErrorPages.tsx';
import { Navigation } from './sites/Navigation.tsx';
import { Sites } from './sites/Sites.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  sites: Sites,
  'error-pages': ErrorPages,
  navigation: Navigation,
  careers: Careers,
  applications: Applications,
  'career-settings': CareerSettings,
  submissions: Submissions,
  newsletter: Newsletter,
};
