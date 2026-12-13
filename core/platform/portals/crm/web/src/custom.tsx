import type { CustomSections } from '@dashapp/platform-ui';
import { CustomFields } from './CustomFields.tsx';
import { CallPrompts } from './data/CallPrompts.tsx';
import { OptionLists } from './data/OptionLists.tsx';
import { ServicesOffered } from './data/ServicesOffered.tsx';
import { EmailVerifier } from './EmailVerifier.tsx';
import { LeadStages } from './LeadStages.tsx';
import { AudiencePage } from './leads/audience/AudiencePage.tsx';
import { BulkSendsPage } from './leads/audience/BulkSends.tsx';
import { ImportPage } from './leads/import/ImportPage.tsx';
import { LeadsPage } from './leads/LeadsPage.tsx';
import { HomeDashboard } from './leads/reports/HomeDashboard.tsx';
import { LeadsDashboardPage } from './leads/reports/LeadsDashboardPage.tsx';
import { LeadsFunnelPage } from './leads/reports/LeadsFunnelPage.tsx';
import { SurveySettings } from './leads/surveys/SurveySettings.tsx';
import { MoveLeads } from './MoveLeads.tsx';
import { Pipeline } from './Pipeline.tsx';
import { QualityAnalytics } from './QualityAnalytics.tsx';
import { QualitySettings } from './QualitySettings.tsx';
import { Reminders } from './Reminders.tsx';
import { Research } from './Research.tsx';
import { EmailTemplateSettings } from './templates/settings/EmailTemplateSettings.tsx';
import { TemplatesPage } from './templates/TemplatesPage.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  home: HomeDashboard,
  leads: LeadsPage,
  audience: AudiencePage,
  pipeline: Pipeline,
  'leads-dashboard': LeadsDashboardPage,
  funnel: LeadsFunnelPage,
  quality: QualityAnalytics,
  research: Research,
  reminders: Reminders,
  broadcasts: BulkSendsPage,
  'email-verifier': EmailVerifier,
  'move-leads': MoveLeads,
  import: ImportPage,
  'lead-stages': LeadStages,
  'custom-fields': CustomFields,
  'quality-settings': QualitySettings,
  'lead-surveys': SurveySettings,
  'email-templates': TemplatesPage,
  'email-settings': EmailTemplateSettings,
  'call-scripts': CallPrompts,
  'services-offered': ServicesOffered,
  'option-lists': OptionLists,
};
