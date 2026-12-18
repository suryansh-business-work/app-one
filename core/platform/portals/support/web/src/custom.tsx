import type { CustomSections } from '@dashapp/platform-ui';
import { Callbacks } from './Callbacks.tsx';
import { Customers } from './Customers.tsx';
import { FaqSubmissions } from './FaqSubmissions.tsx';
import { LearningInsights } from './LearningInsights.tsx';
import { Learnings } from './Learnings.tsx';
import { LiveChat } from './LiveChat.tsx';
import { MailAutomation } from './MailAutomation.tsx';
import { Problems } from './Problems.tsx';
import { Settings } from './Settings.tsx';
import { Tickets } from './Tickets.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  tickets: Tickets,
  callbacks: Callbacks,
  'live-chat': LiveChat,
  problems: Problems,
  customers: Customers,
  'faq-submissions': FaqSubmissions,
  learnings: Learnings,
  'learning-insights': LearningInsights,
  'mail-automation': MailAutomation,
  settings: Settings,
};
