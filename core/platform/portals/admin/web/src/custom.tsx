import type { CustomSections } from '@dashapp/platform-ui';
import { AccessChanges, MemberHistory } from './AccessChanges.tsx';
import { AppSettings } from './AppSettings.tsx';
import { Approvals } from './Approvals.tsx';
import { Badges } from './Badges.tsx';
import { Branding } from './Branding.tsx';
import { Categories } from './Categories.tsx';
import { EmailValidations } from './EmailValidations.tsx';
import { Members } from './Members.tsx';
import { Benefits, Plans } from './Membership.tsx';
import { Roles } from './Roles.tsx';
import { UploadSettings } from './UploadSettings.tsx';
import { UsersDashboard } from './UsersDashboard.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  members: Members,
  'access-changes': AccessChanges,
  'member-history': MemberHistory,
  'users-dashboard': UsersDashboard,
  roles: Roles,
  approvals: Approvals,
  categories: Categories,
  plans: Plans,
  benefits: Benefits,
  badges: Badges,
  'email-validations': EmailValidations,
  branding: Branding,
  'app-settings': AppSettings,
  'upload-settings': UploadSettings,
};
