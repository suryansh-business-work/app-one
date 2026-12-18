import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatRelative } from '../format.ts';
import { countryName, dateText, dateTimeText, formatPattern, numberText, relativeText } from './formats.ts';
import { announceLanguage, fill, localeOf, lookup, msg, NO_TEXTS, onLanguage, setUiLanguage, t, tn, uiLanguage, uiLocale, type UiLanguage } from './texts.ts';

const speak = (language: Partial<UiLanguage>) => setUiLanguage({ code: 'hi', rtl: false, dateFormat: null, timeFormat: null, ...NO_TEXTS, ...language });

afterEach(() => setUiLanguage(null));

describe('t', () => {
  it('shows the English text while there is no language, and for a text without a translation', () => {
    expect(t('Save')).toBe('Save');
    speak({ texts: { Save: 'सहेजें' } });
    expect(t('Save')).toBe('सहेजें');
    expect(t('Cancel')).toBe('Cancel');
    expect(t('constructor')).toBe('constructor');
    expect(msg('Save')).toBe('Save');
  });

  it('puts the values in, writes numbers as the language does, and leaves an unknown name visible', () => {
    expect(t('{{n}} of {{total}}', { n: 1500 })).toBe('1500 of {{total}}');
    speak({ code: 'de', texts: { 'Deleted {{n}} of {{name}}': '{{name}}: {{n}} gelöscht' } });
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-DE']);
    setUiLanguage(uiLanguage());
    expect(t('Deleted {{n}} of {{name}}', { n: 1500, name: 'Asha' })).toBe('Asha: 1.500 gelöscht');
    expect(fill('{{n}}')).toBe('{{n}}');
  });

  it('prefers the wording of the field, then of the module, then the one for everywhere', () => {
    const texts = { texts: { Open: 'a' }, places: { leads: { Open: 'b' }, 'leads.stage': { Open: 'c' } } };
    expect(lookup(texts, 'Open')).toBe('a');
    expect(lookup(texts, 'Open', 'deals')).toBe('a');
    expect(lookup(texts, 'Open', 'leads.source')).toBe('b');
    expect(lookup(texts, 'Open', 'leads.stage')).toBe('c');
    speak(texts);
    expect(t('Open', undefined, 'leads')).toBe('b');
  });

  it('reads a translation with plural forms as its general one', () => {
    speak({ texts: { Leads: { one: 'x', other: 'y' }, Deals: { one: 'x' } } });
    expect(t('Leads')).toBe('y');
    expect(t('Deals')).toBe('Deals');
  });
});

describe('tn', () => {
  const leads = (n: number) => tn(n, '{{count}} lead', '{{count}} leads');

  it('counts in English', () => {
    expect([leads(0), leads(1), leads(2)]).toEqual(['0 leads', '1 lead', '2 leads']);
    expect(tn(2, 'one {{what}}', '{{count}} {{what}}', { what: 'x', count: 'two' })).toBe('two x');
  });

  it('uses every plural form of the language, and the general one where a form is missing', () => {
    speak({ code: 'ru', texts: { '{{count}} leads': { one: '{{count}} лид', few: '{{count}} лида', other: '{{count}} лидов' } } });
    expect([leads(1), leads(3), leads(5)]).toEqual(['1 лид', '3 лида', '5 лидов']);
    speak({ code: 'ja', texts: { '{{count}} leads': 'リード {{count}} 件' } });
    expect(leads(1)).toBe('リード 1 件');
    speak({ texts: { '{{count}} leads': {} } });
    expect(leads(2)).toBe('2 leads');
  });
});

describe('the language in use', () => {
  it('is written with the region of the browser when it is the same language', () => {
    expect(localeOf('hi', ['en-US', 'hi-IN'])).toBe('hi-IN-u-nu-latn');
    expect(localeOf('ar', ['en-US'])).toBe('ar-u-nu-latn');
    expect(localeOf('pt-BR', ['pt-PT'])).toBe('pt-BR-u-nu-latn');
    expect(localeOf('not a language', [])).toBe('en');
  });

  it('is undefined for the browser until one is set, and tells who listens', () => {
    expect(uiLocale()).toBeUndefined();
    const told = vi.fn();
    const stop = onLanguage(told);
    speak({});
    announceLanguage();
    expect(told).toHaveBeenCalledTimes(1);
    stop();
    announceLanguage();
    expect(told).toHaveBeenCalledTimes(1);
    expect(uiLocale()).toMatch(/^hi/);
  });
});

describe('formats', () => {
  const morning = new Date(2026, 7, 5, 9, 4, 7);
  const night = new Date(2026, 11, 15, 0, 30);

  it('writes a date with the organization\'s pattern', () => {
    expect(formatPattern(morning, 'dd MMM yyyy')).toBe('05 Aug 2026');
    expect(formatPattern(morning, "EEEE d MMMM yy 'at' H:mm:ss")).toBe('Wednesday 5 August 26 at 9:04:07');
    expect(formatPattern(morning, 'EEE dd/MM/yyyy M HH')).toBe('Wed 05/08/2026 8 09');
    expect(formatPattern(morning, 'hh:mm a')).toBe('09:04 AM');
    expect(formatPattern(night, 'h:mm a')).toBe('12:30 AM');
    expect(formatPattern(new Date(2026, 1, 1, 15), 'h a')).toBe('3 PM');
  });

  it('uses the names of the language', () => {
    speak({ code: 'fr' });
    expect(formatPattern(morning, 'd MMMM yyyy')).toBe('5 août 2026');
    expect(numberText(0.5)).toBe('0,5');
    expect(numberText(-0)).toBe('0');
    expect(countryName('IN', 'India')).toBe('Inde');
    setUiLanguage(null);
    expect(countryName('IN', 'India')).toBe('India');
  });

  it('writes dates as the language does where the organization set nothing', () => {
    speak({ code: 'de' });
    expect(dateText(morning)).toBe('05.08.2026');
    expect(dateTimeText(morning)).toBe('05.08.2026, 09:04');
    speak({ code: 'de', timeFormat: 'HH:mm:ss' });
    expect(dateTimeText(morning)).toBe('05.08.2026, 09:04:07');
    speak({ code: 'de', dateFormat: 'yyyy-MM-dd' });
    expect(dateText(morning)).toBe('2026-08-05');
    expect(dateTimeText(morning)).toBe('2026-08-05, 09:04');
  });

  it('says how long ago in words', () => {
    speak({ code: 'de' });
    const now = morning.getTime();
    const at = (seconds: number) => relativeText(new Date(now + seconds * 1000), now);
    expect(at(-3 * 86_400)).toBe('vor 3 Tagen');
    expect(at(7200)).toBe('in 2 Stunden');
    expect(at(0)).toBe('jetzt');
    expect(relativeText(new Date(Date.now() - 400 * 86_400_000))).toBe('letztes Jahr');
    expect(formatRelative(new Date(Date.now() - 3 * 86_400_000).toISOString())).toBe('vor 3 Tagen');
    speak({ code: 'en' });
    expect(formatRelative(new Date(Date.now() - 3 * 86_400_000).toISOString())).toBe('3 days ago');
  });
});
