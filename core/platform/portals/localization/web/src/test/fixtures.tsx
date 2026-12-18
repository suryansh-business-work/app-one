/** Sample answers of the portal's API, and a page drawn with the address beside it. */
import type { Job, OrgRole, PortalDefinition } from '@dashapp/platform-ui';
import { renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { useLocation } from 'react-router-dom';
import { expect } from 'vitest';
import portal from '../../../portal.json';
import type { Coverage, OrgLanguage, Overview, TextDetail, TextPage, TextRow, Translation } from '../api.ts';

export const definition = portal as PortalDefinition;
export const API = '/api/o/acme/l10n';
export const LANGUAGES = `GET ${API}/languages`;
export const TEXTS = `GET ${API}/texts`;
export const JOBS = 'GET /api/o/acme/jobs';

export const coverage = (change: Partial<Coverage> = {}): Coverage => ({ total: 10, approved: 4, review: 2, outdated: 0, missing: 4, ...change });

export const english: OrgLanguage = { code: 'en', name: 'English', nativeName: 'English', rtl: false, on: true, people: 3 };
export const hindi: OrgLanguage = { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', rtl: false, on: true, people: 1, coverage: coverage() };
export const arabic: OrgLanguage = { code: 'ar', name: 'Arabic', nativeName: 'العربية', rtl: true, on: false, people: 0, coverage: coverage({ approved: 10, review: 0, missing: 0 }) };

export const overview = (change: Partial<Overview> = {}): Overview => ({
  default: 'en', autoPublish: true, autoTranslate: false, chosenPortals: [], version: 3, unpublished: false, manages: true,
  languages: [english, hindi, arabic],
  portals: [
    { id: 'shared', name: 'Every portal', texts: 6, on: true, coverage: { hi: coverage({ total: 0, approved: 0, review: 0, missing: 0 }) } },
    { id: 'crm', name: 'CRM', texts: 4, on: true, coverage: { hi: coverage({ total: 4, approved: 1, review: 1, missing: 2 }) } },
    { id: 'hr', name: 'HR', texts: 0, on: false, coverage: null },
  ],
  known: [
    { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', rtl: false },
    { code: 'fr', name: 'French', nativeName: 'Français', rtl: false },
    { code: 'ur', name: 'Urdu', nativeName: 'اردو', rtl: true },
  ],
  ...change,
});
/** Nothing but English. */
export const bare = (change: Partial<Overview> = {}): Overview => overview({ languages: [english], portals: [], ...change });

export const translation = (change: Partial<Translation> = {}): Translation => ({
  locale: 'hi', text: 't1', place: '', value: 'लीड्स', live: 'लीड्स', said: 'Leads', state: 'approved', origin: 'person', version: 2,
  updatedBy: 'max@acme.com', updatedAt: '2026-12-01T09:00:00Z', ...change,
});
export const row = (change: Partial<TextRow> = {}): TextRow => ({
  id: 't1', text: 'Leads', one: null, wording: null, portals: ['crm'], kinds: ['module'], state: 'approved', places: 0, translation: translation(), ...change,
});
export const page = (items: TextRow[], change: Partial<TextPage> = {}): TextPage => ({ items, total: items.length, page: 1, pageSize: 25, counts: coverage(), ...change });

export const detail = (change: Partial<TextDetail> = {}): TextDetail => ({
  id: 't1', text: 'Leads', one: null, wording: 'Leads', names: [], glossary: [],
  places: [{ portal: 'crm', portalName: 'CRM', place: 'leads', kind: 'module' }],
  translations: [translation()], ...change,
});

export const job = (change: Partial<Job> = {}): Job => ({
  id: 'j1', kind: 'translate', label: 'Translate into Hindi', url: '', status: 'running', total: 4, succeeded: 1, failed: 0, percent: 0.25, failures: [], stats: {},
  params: {}, result: null, errorMessage: '', startedBy: 'asha@acme.com', retryOf: null, createdAt: '2026-12-01T09:00:00Z', updatedAt: '2026-12-01T09:00:00Z',
  finishedAt: null, dismissed: false, mine: true, canCancel: true, ...change,
});
export const jobs = (...items: Job[]) => ({ items, total: items.length, page: 1, pageSize: 5 });

const Address = () => {
  const { pathname, search } = useLocation();
  return <output aria-label="address">{pathname + search}</output>;
};

export function renderAt(ui: ReactElement, path = '/o/acme', role: OrgRole = 'admin', reload?: () => void) {
  return renderPage(<>{ui}<Address /></>, { definition, path, session: sessionAs('localization', role), reload });
}

/** The message at the bottom says this; it is closed, so that the next one shows. */
export async function toast(message: string) {
  const text = await screen.findByText(message);
  await userEvent.click(within(text.closest<HTMLElement>('[role="alert"], [role="status"]')!).getByRole('button', { hidden: true }));
  await waitFor(() => expect(text).not.toBeInTheDocument());
}
