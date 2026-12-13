import type { CustomSections } from '@dashapp/platform-ui';
import { Broadcasts } from './Broadcasts.tsx';
import { CustomFields } from './CustomFields.tsx';
import { EmailSettings } from './EmailSettings.tsx';
import { EmailVerifier } from './EmailVerifier.tsx';
import { Funnel } from './Funnel.tsx';
import { Import } from './Import.tsx';
import { LeadsDashboard } from './LeadsDashboard.tsx';
import { LeadStages } from './LeadStages.tsx';
import { MoveLeads } from './MoveLeads.tsx';
import { Pipeline } from './Pipeline.tsx';
import { QualityAnalytics } from './QualityAnalytics.tsx';
import { QualitySettings } from './QualitySettings.tsx';
import { Reminders } from './Reminders.tsx';
import { Research } from './Research.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  pipeline: Pipeline,
  'leads-dashboard': LeadsDashboard,
  funnel: Funnel,
  quality: QualityAnalytics,
  research: Research,
  reminders: Reminders,
  broadcasts: Broadcasts,
  'email-verifier': EmailVerifier,
  'move-leads': MoveLeads,
  import: Import,
  'lead-stages': LeadStages,
  'custom-fields': CustomFields,
  'quality-settings': QualitySettings,
  'email-settings': EmailSettings,
};
