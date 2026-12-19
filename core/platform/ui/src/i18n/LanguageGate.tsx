import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import { Fragment, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { orgApi, request } from '../api.ts';
import type { SessionOrg } from '../types.ts';
import { announceLanguage, NO_TEXTS, setUiLanguage, SOURCE_LANGUAGE, type Texts, type UiLanguage } from './texts.ts';

type Stored = { key: string } & Texts;
const place = (org: string, portal: string) => `dashapp.texts.${org}.${portal}`;

/** The texts this browser kept, while they are still the published ones. */
function readTexts(org: string, portal: string, key: string): Texts | null {
  try {
    const kept = JSON.parse(window.localStorage.getItem(place(org, portal)) ?? 'null') as Stored | null;
    return kept?.key === key ? { texts: kept.texts, places: kept.places } : null;
  } catch {
    return null;
  }
}

function keepTexts(org: string, portal: string, kept: Stored): void {
  try {
    window.localStorage.setItem(place(org, portal), JSON.stringify(kept));
  } catch {
    // Storage full or blocked: they load again next time.
  }
}

function markPage(language: UiLanguage | null): void {
  document.documentElement.lang = language?.code ?? SOURCE_LANGUAGE;
  document.documentElement.dir = language?.rtl ? 'rtl' : 'ltr';
}

/**
 * Sets the language of everything inside it to the person's own in this organization, and loads its texts first
 * (kept in the browser until Localization publishes new ones). When they cannot load, the page opens in English.
 * Nothing to wait for where an organization has no languages of its own.
 */
export function LanguageGate({ org, portal, children }: Readonly<{ org: SessionOrg; portal: string; children: ReactNode }>) {
  const i18n = org.i18n ?? null;
  const key = i18n?.version ? `${i18n.locale}@${i18n.version}` : '';
  const [loaded, setLoaded] = useState<(Stored & { org: string }) | null>(null);
  const kept = useMemo(() => (key ? readTexts(org.slug, portal, key) : NO_TEXTS), [org.slug, portal, key]);
  const texts = kept ?? (loaded?.key === key && loaded.org === org.slug ? loaded : null);

  useEffect(() => {
    if (kept) return undefined;
    const controller = new AbortController();
    request<Texts>(`${orgApi(org.slug)}/i18n/${encodeURIComponent(key.split('@')[0]!)}`, { signal: controller.signal })
      .then((got) => {
        const next = { key, texts: got.texts, places: got.places };
        keepTexts(org.slug, portal, next);
        setLoaded({ ...next, org: org.slug });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ key, ...NO_TEXTS, org: org.slug });
      });
    return () => controller.abort();
  }, [kept, org.slug, portal, key]);

  const { locale, dateFormat = null, timeFormat = null } = i18n ?? {};
  const rtl = i18n?.languages.some((l) => l.code === locale && l.rtl) ?? false;
  const language = useMemo<UiLanguage | null>(
    () => (locale ? { code: locale, rtl, dateFormat, timeFormat, texts: (texts ?? NO_TEXTS).texts, places: (texts ?? NO_TEXTS).places } : null),
    [locale, rtl, dateFormat, timeFormat, texts],
  );
  // Before the page below draws: it reads `t()` while it renders.
  setUiLanguage(language);
  useLayoutEffect(() => {
    setUiLanguage(language);
    markPage(language);
    announceLanguage();
  }, [language]);
  // Pages outside an organization are in English.
  useLayoutEffect(() => () => {
    setUiLanguage(null);
    markPage(null);
    announceLanguage();
  }, []);

  if (!texts) return <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}><CircularProgress size={24} aria-label="Loading your language" /></Box>;
  return <Fragment key={`${locale ?? ''}@${key}`}>{children}</Fragment>;
}
