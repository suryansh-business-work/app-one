/**
 * The language of the screens. English is the source: texts are written in English in the code (`t('Save')`) and in
 * the definition, and read in English when there is no translation. The translations are the Localization portal's;
 * the engine serves the open organization's (`LanguageGate` loads them before a page shows).
 *
 * One organization and one language are open at a time, so this is one value for the whole page, like the currency.
 */

/** A translation: a text, or its plural forms (`{ one: '…', other: '…' }`). */
export type Translated = string | Readonly<Record<string, string>>;
/** `texts`: English → translation, everywhere. `places`: the ones that read differently in a module or a field. */
export type Texts = { texts: Readonly<Record<string, Translated>>; places: Readonly<Record<string, Readonly<Record<string, Translated>>>> };
export type Vars = Readonly<Record<string, string | number>>;

/** The language in use. */
export type UiLanguage = Texts & {
  /** `hi`, `pt-BR` */
  code: string;
  rtl: boolean;
  /** How the organization writes dates and times (`dd MMM yyyy`, `HH:mm`); null: as the language does. */
  dateFormat: string | null;
  timeFormat: string | null;
};

export const SOURCE_LANGUAGE = 'en';
export const NO_TEXTS: Texts = Object.freeze({ texts: {}, places: {} });

let current: UiLanguage | null = null;
let locale: string | undefined;
const listeners = new Set<() => void>();

/** The language set by the shell; null where an organization chose no language and no format. */
export const uiLanguage = (): UiLanguage | null => current;

/** For `Intl`: undefined (the browser's own) until an organization chose its languages. */
export const uiLocale = (): string | undefined => locale;

/** `hi` as the person's browser writes it (`hi-IN`), with the digits 0 to 9. */
export function localeOf(code: string, wanted: readonly string[] = navigator.languages): string {
  const base = (tag: string) => tag.toLowerCase().split('-')[0];
  const own = code.includes('-') ? undefined : wanted.find((tag) => base(tag) === base(code));
  try {
    return new Intl.Locale(own ?? code, { numberingSystem: 'latn' }).toString();
  } catch {
    return SOURCE_LANGUAGE;
  }
}

/** Sets the language of everything drawn from now on. The shell calls it; pages read `t()`. */
export function setUiLanguage(next: UiLanguage | null): void {
  current = next;
  locale = next ? localeOf(next.code) : undefined;
}

/** Tells `useUiLanguage` (the theme, the writing direction) that the language changed. */
export const announceLanguage = (): void => listeners.forEach((tell) => tell());
export function onLanguage(tell: () => void): () => void {
  listeners.add(tell);
  return () => void listeners.delete(tell);
}

// ---- Looking up ----

const own = <T>(map: Readonly<Record<string, T>> | undefined, key: string): T | undefined => (map && Object.hasOwn(map, key) ? map[key] : undefined);

/** The translation of `text` at `place`: there (`leads.stage`), else in its module (`leads`), else everywhere. */
export function lookup(bundle: Texts, text: string, place = ''): Translated | undefined {
  if (!place) return own(bundle.texts, text);
  const module = place.split('.')[0]!;
  return own(own(bundle.places, place), text) ?? own(own(bundle.places, module), text) ?? own(bundle.texts, text);
}

const numberText = (value: number): string => (locale ? value.toLocaleString(locale) : String(value));

/** `Deleted “{{name}}”.` with its values. An unknown name stays as it is, so a mistake shows. */
export function fill(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => {
    const value = own(vars, name);
    if (value === undefined) return whole;
    return typeof value === 'number' ? numberText(value) : value;
  });
}

/**
 * The text in the person's language: `t('Save')`, `t('Deleted “{{name}}”.', { name })`. `place` picks the wording of
 * one module or field (`leads`, `leads.stage`). Call it while rendering, never in a constant at the top of a file
 * (write `msg('Save')` there, and `t(label)` where it shows). The text itself has to be a plain string in the code:
 * `ui/scripts/texts.mjs` collects them for the translators.
 */
export function t(text: string, vars?: Vars, place?: string): string {
  const found = current ? lookup(current, text, place) : undefined;
  return fill(typeof found === 'string' ? found : found?.other ?? text, vars);
}

/** A text that counts: `tn(n, '{{count}} lead', '{{count}} leads')`, with every plural form of the language. */
export function tn(count: number, one: string, other: string, vars?: Vars, place?: string): string {
  const all = { count, ...vars };
  const found = current ? lookup(current, other, place) : undefined;
  if (found === undefined) return fill(count === 1 ? one : other, all);
  if (typeof found === 'string') return fill(found, all);
  return fill(found[new Intl.PluralRules(locale).select(count)] ?? found.other ?? other, all);
}

/** Marks a text written in a constant for the translators; `t()` translates it where it shows. */
export const msg = <T extends string>(text: T): T => text;
