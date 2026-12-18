/**
 * The Website portal's form rules, checked on the field before sending. They match the server's (rules.rs), so a
 * form never sends what the server would refuse; the server checks again.
 */
import { z, orgCurrency } from '@dashapp/platform-ui';

export const JOB_LIMITS = {
  title: 160, slug: 180, department: 80, summary: 500, description: 10_000, location: 120, education: 160, email: 254,
  seoTitle: 70, seoDescription: 170, experience: 60, openings: 10_000, salary: 1_000_000_000, lines: 30, lineLength: 300,
  hrName: 120, expiryDays: 365,
} as const;
const L = JOB_LIMITS;

export const EMPLOYMENT_TYPES = [['full-time', 'Full-time'], ['part-time', 'Part-time'], ['internship', 'Internship'], ['contract', 'Contract'], ['freelance', 'Freelance'], ['temporary', 'Temporary']] as const;
export const WORK_MODES = [['on-site', 'On-site'], ['remote', 'Remote'], ['hybrid', 'Hybrid']] as const;
export const SALARY_PERIODS = [['month', 'Per month'], ['year', 'Per year']] as const;
export const JOB_LISTS = ['responsibilities', 'requirements', 'niceToHave', 'skills', 'benefits'] as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?\d{6,15}$/;
export const SITE_PATH = /^\/(?:[a-z0-9]+(?:[-/][a-z0-9]+)*)?$/;
export const NAV_URL = /^(\/\S*|https?:\/\/\S+|mailto:\S+|tel:\S+)$/;
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Non-blank lines, trimmed (a bullet list kept one item per line). */
export const linesOf = (s: string): string[] => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

/** `my-role` from "My Role!" (at most 180 characters). */
export function slugify(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, L.slug).replace(/-+$/, '');
}

export type JobForm = {
  title: string; slug: string; department: string; summary: string; description: string; employmentType: string; workMode: string;
  location: string; experienceMin: string; experienceMax: string; education: string; openings: string; salaryMin: string; salaryMax: string;
  salaryCurrency: string; salaryPeriod: string; showSalary: boolean; responsibilities: string; requirements: string; niceToHave: string;
  skills: string; benefits: string; applyBy: string; applicationsClosed: boolean; hrEmail: string; hrPhone: string; seoTitle: string;
  seoDescription: string; published: boolean; sortOrder: string;
};
export const isPicture = (url: string) => url === '' || (url.length <= 1000 && /^https?:\/\/\S+$/.test(url));

export const emptyJob: JobForm = {
  title: '', slug: '', department: '', summary: '', description: '', employmentType: 'full-time', workMode: 'on-site', location: '',
  experienceMin: '', experienceMax: '', education: '', openings: '', salaryMin: '', salaryMax: '', salaryCurrency: '', salaryPeriod: 'year',
  showSalary: false, responsibilities: '', requirements: '', niceToHave: '', skills: '', benefits: '', applyBy: '', applicationsClosed: false,
  hrEmail: '', hrPhone: '', seoTitle: '', seoDescription: '', published: true, sortOrder: '',
};

type Issues = Record<string, string>;
const isBlank = (s: string) => s.trim() === '';
const wholeOrBlank = (s: string) => (isBlank(s) ? null : Number(s.trim()));

function wholeRule(e: Issues, key: string, raw: string, max: number) {
  if (isBlank(raw)) return;
  const n = Number(raw.trim());
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) e[key] = 'Enter a whole number';
  else if (n > max) e[key] = `Must be at most ${max}`;
}

function lengthRule(e: Issues, key: string, raw: string, max: number, required?: string) {
  const v = raw.trim();
  if (!v) {
    if (required) e[key] = `${required} is required`;
  } else if ([...v].length > max) e[key] = `Use ${max} characters or fewer`;
}

/** Every rule of the job post form, by field; empty when the form can be saved. */
export function jobIssues(f: JobForm): Issues {
  const e: Issues = {};
  lengthRule(e, 'title', f.title, L.title, 'Job title');
  lengthRule(e, 'slug', f.slug, L.slug);
  if (!isBlank(f.slug) && !slugify(f.slug)) e.slug = 'Use letters and digits in the web address';
  lengthRule(e, 'department', f.department, L.department, 'Department');
  lengthRule(e, 'summary', f.summary, L.summary, 'Summary');
  lengthRule(e, 'description', f.description, L.description, 'Description');
  if (!f.employmentType) e.employmentType = 'Employment type is required';
  if (!f.workMode) e.workMode = 'Work mode is required';
  lengthRule(e, 'location', f.location, L.location, 'Location');
  wholeRule(e, 'experienceMin', f.experienceMin, L.experience);
  wholeRule(e, 'experienceMax', f.experienceMax, L.experience);
  lengthRule(e, 'education', f.education, L.education);
  wholeRule(e, 'openings', f.openings, L.openings);
  wholeRule(e, 'salaryMin', f.salaryMin, L.salary);
  wholeRule(e, 'salaryMax', f.salaryMax, L.salary);
  wholeRule(e, 'sortOrder', f.sortOrder, 4_294_967_295);
  if (!isBlank(f.salaryCurrency) && !/^[A-Z]{3}$/.test(f.salaryCurrency.trim())) e.salaryCurrency = 'Currency is a three-letter code';
  for (const key of JOB_LISTS) {
    const lines = linesOf(f[key]);
    if (lines.length > L.lines) e[key] = `At most ${L.lines} lines`;
    else if (lines.some((x) => [...x].length > L.lineLength)) e[key] = `Each line can have at most ${L.lineLength} characters`;
  }
  if (!isBlank(f.hrEmail) && (f.hrEmail.trim().length > L.email || !EMAIL.test(f.hrEmail.trim()))) e.hrEmail = 'Enter a valid HR email';
  if (!isBlank(f.hrPhone) && !PHONE.test(f.hrPhone.trim())) e.hrPhone = 'HR contact must be digits with optional + prefix';
  lengthRule(e, 'seoTitle', f.seoTitle, L.seoTitle);
  lengthRule(e, 'seoDescription', f.seoDescription, L.seoDescription);
  const [eMin, eMax] = [wholeOrBlank(f.experienceMin), wholeOrBlank(f.experienceMax)];
  if (eMin !== null && eMax !== null && !e.experienceMin && !e.experienceMax && eMin > eMax) e.experienceMax = 'Maximum experience cannot be below the minimum';
  const [sMin, sMax] = [wholeOrBlank(f.salaryMin), wholeOrBlank(f.salaryMax)];
  if (sMin !== null && sMax !== null && !e.salaryMin && !e.salaryMax && sMin > sMax) e.salaryMax = 'Maximum salary cannot be below the minimum';
  if (f.showSalary && sMin === null && sMax === null) e.salaryMin ??= 'Add a salary figure or hide the salary';
  return e;
}

/** The values a job post is saved with: trimmed text, numbers, the apply-by date at the end of that day (UTC). */
export function jobValues(f: JobForm): Record<string, unknown> {
  const t = (s: string) => (s.trim() ? s.trim() : null);
  const n = (s: string) => (s.trim() ? Number(s.trim()) : null);
  const list = (s: string) => (linesOf(s).length ? linesOf(s).join('\n') : null);
  return {
    title: f.title.trim(), slug: t(f.slug) ? slugify(f.slug) : null, department: f.department.trim(), summary: f.summary.trim(),
    description: f.description.trim(), employmentType: f.employmentType, workMode: f.workMode, location: f.location.trim(),
    experienceMin: n(f.experienceMin), experienceMax: n(f.experienceMax), education: t(f.education), openings: n(f.openings),
    salaryMin: n(f.salaryMin), salaryMax: n(f.salaryMax), salaryCurrency: t(f.salaryCurrency), salaryPeriod: f.salaryPeriod || null,
    showSalary: f.showSalary, responsibilities: list(f.responsibilities), requirements: list(f.requirements), niceToHave: list(f.niceToHave),
    skills: list(f.skills), benefits: list(f.benefits), applyBy: f.applyBy ? `${f.applyBy}T23:59:59Z` : null,
    applicationsClosed: f.applicationsClosed, hrEmail: t(f.hrEmail), hrPhone: t(f.hrPhone), seoTitle: t(f.seoTitle),
    seoDescription: t(f.seoDescription), published: f.published, sortOrder: n(f.sortOrder),
  };
}

/** The form for a saved job (or an empty one with the settings' HR contact left to the default). */
export function jobForm(values: Record<string, unknown> | null): JobForm {
  if (!values) return { ...emptyJob, salaryCurrency: orgCurrency() };
  const s = (k: string) => (typeof values[k] === 'string' ? (values[k] as string) : typeof values[k] === 'number' ? String(values[k]) : '');
  const b = (k: string, d: boolean) => (typeof values[k] === 'boolean' ? (values[k] as boolean) : d);
  const out = { ...emptyJob };
  for (const key of Object.keys(emptyJob) as Array<keyof JobForm>) {
    if (typeof emptyJob[key] === 'boolean') (out as Record<string, unknown>)[key] = b(key, emptyJob[key] as boolean);
    else (out as Record<string, unknown>)[key] = s(key);
  }
  out.applyBy = s('applyBy').slice(0, 10);
  if (!out.salaryCurrency) out.salaryCurrency = orgCurrency();
  return out;
}

// ---- Careers settings ----

export type SettingsForm = {
  hrEmail: string; hrName: string; hrPhone: string; countryCode: string; defaultExpiryDays: string;
  showClosedJobs: boolean; showApplicantCount: boolean; requirePhone: boolean; requireResume: boolean; notifyHr: boolean;
  confirmApplicants: boolean;
};

export const settingsSchema = z
  .object({
    hrEmail: z.string().trim().min(1, 'HR email is required').max(L.email, 'Enter a valid HR email').regex(EMAIL, 'Enter a valid HR email'),
    hrName: z.string().trim().max(L.hrName, `Use ${L.hrName} characters or fewer`),
    hrPhone: z.string().trim().refine((v) => v === '' || PHONE.test(v), 'HR contact must be digits with optional + prefix'),
    countryCode: z.string().trim().refine((v) => v === '' || /^[A-Z]{2}$/.test(v), 'Country code is two letters, like IN'),
    defaultExpiryDays: z
      .string()
      .trim()
      .refine((v) => v === '' || (Number.isInteger(Number(v)) && Number(v) >= 0), 'Enter a whole number')
      .refine((v) => v === '' || Number(v) <= L.expiryDays, `At most ${L.expiryDays} days`),
    showClosedJobs: z.boolean(), showApplicantCount: z.boolean(), requirePhone: z.boolean(), requireResume: z.boolean(), notifyHr: z.boolean(),
    confirmApplicants: z.boolean(),
  })
  .transform((v) => ({
    ...v,
    hrName: v.hrName || null,
    hrPhone: v.hrPhone || null,
    countryCode: v.countryCode || null,
    defaultExpiryDays: v.defaultExpiryDays === '' ? null : Number(v.defaultExpiryDays),
  }));

// ---- Form settings ----

export type FormsForm = {
  alertEmails: string; autoReply: boolean; replySubject: string; replyText: string; welcome: boolean; welcomeSubject: string; welcomeText: string;
  allowFiles: boolean; askQuestion: boolean;
};
const words = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer`).transform((v) => v || null);
const addresses = (s: string) => [...new Set(s.toLowerCase().split(/[\s,;]+/).filter(Boolean))];

export const formsSchema = z.object({
  alertEmails: z.string()
    .refine((v) => addresses(v).every((e) => EMAIL.test(e)), 'List emails like hello@example.com, separated by commas')
    .refine((v) => addresses(v).length <= 10, 'At most 10 emails')
    .transform(addresses),
  autoReply: z.boolean(), replySubject: words(150), replyText: words(4000),
  welcome: z.boolean(), welcomeSubject: words(150), welcomeText: words(4000),
  allowFiles: z.boolean(), askQuestion: z.boolean(),
});

// ---- Navigation ----

export type NavForm = { label: string; url: string; area: string; group: string; sortOrder: string; newTab: boolean; active: boolean };

export const navSchema = z
  .object({
    label: z.string().trim().min(1, 'Give the link a label').max(80, 'Use 80 characters or fewer'),
    url: z.string().trim().min(1, 'Where does the link go?').regex(NAV_URL, 'Use a site path like /about, an http(s) link, mailto: or tel:'),
    area: z.enum(['header', 'footer'], { message: 'Choose header or footer' }),
    group: z.string().trim().max(60, 'Use 60 characters or fewer'),
    sortOrder: z.string().trim().refine((v) => v === '' || (Number.isInteger(Number(v)) && Number(v) >= 0), 'Enter a whole number'),
    newTab: z.boolean(),
    active: z.boolean(),
  })
  .transform((v) => ({ ...v, group: v.group || null, sortOrder: v.sortOrder === '' ? null : Number(v.sortOrder) }));

// ---- Error pages ----

export const ERROR_PAGES = [
  { code: '404', path: '/404', title: 'Page not found', hint: 'Shown when an address has no page.' },
  { code: '500', path: '/500', title: 'Something went wrong', hint: 'Shown when the site fails to build a page.' },
  { code: '503', path: '/503', title: 'Back soon', hint: 'Shown while the site is down for maintenance.' },
] as const;

// ---- Sites ----

const short = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer`);
const webLink = z.string().trim().refine((v) => v === '' || /^https?:\/\/\S+$/.test(v), 'Use an http(s) link');
const jsonText = z.string().trim().refine((v) => {
  if (!v) return true;
  try {
    JSON.parse(v);
    return true;
  } catch {
    return false;
  }
}, 'This is not valid JSON');
/** Texts as the server keeps them: a blank one is null. */
const blankToNull = <T extends Record<string, unknown>>(v: T) =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === '' ? null : x])) as { [K in keyof T]: T[K] | null };
/** The words or paths of a box, one per line or separated by commas. */
export const listOf = (s: string): string[] => [...new Set(s.split(/[\s,]+/).filter(Boolean))];

/** What search engines and shared links show, for a site (its defaults) and for a page. */
const shareShape = {
  seoTitle: short(70), ogImageUrl: webLink, ogTitle: short(120), ogDescription: short(300), keywords: short(300), jsonLd: jsonText,
};

export type SiteForm = {
  name: string; key: string; domains: string; active: boolean; faviconUrl: string; seoTitle: string; seoDescription: string;
  ogImageUrl: string; ogTitle: string; ogDescription: string; twitterCard: string; keywords: string; jsonLd: string;
  headerFragment: string; footerFragment: string; hideFromSearch: boolean; blockedPaths: string;
};

export const siteSchema = z
  .object({
    name: z.string().trim().min(1, 'Name the site').max(120, 'Use 120 characters or fewer'),
    key: z.string().trim().min(1, 'Give the site a key').regex(SLUG, 'A key is lowercase letters, digits and hyphens'),
    domains: z.string().refine(
      (v) => listOf(v).every((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d)),
      'List domains like example.com, separated by commas',
    ),
    active: z.boolean(),
    faviconUrl: webLink,
    seoDescription: short(170),
    twitterCard: z.string(),
    headerFragment: z.string(),
    footerFragment: z.string(),
    hideFromSearch: z.boolean(),
    blockedPaths: z.string().refine((v) => listOf(v).every((p) => p.startsWith('/')), 'Start each path with /, like /thank-you'),
    ...shareShape,
  })
  .transform((v) => ({ ...blankToNull(v), domains: listOf(v.domains.toLowerCase()), blockedPaths: listOf(v.blockedPaths) }));

export type PageForm = { title: string; path: string };

const pageShape = {
  title: z.string().trim().min(1, 'Give the page a title').max(160, 'Use 160 characters or fewer'),
  path: z.string().trim().toLowerCase().regex(SITE_PATH, 'A path looks like /about or /safety/tools: lowercase, no trailing slash'),
};
export const pageSchema = z.object(pageShape);

export type PageSettingsForm = PageForm & {
  seoTitle: string; metaDescription: string; ogImageUrl: string; ogTitle: string; ogDescription: string; keywords: string; jsonLd: string;
  canonicalUrl: string; noindex: boolean; showHeader: boolean; showFooter: boolean; inNavigation: boolean; owner: string; lastReviewed: string;
};

export const pageSettingsSchema = z
  .object({
    ...pageShape, ...shareShape, metaDescription: short(170), canonicalUrl: webLink, noindex: z.boolean(), showHeader: z.boolean(), showFooter: z.boolean(),
    inNavigation: z.boolean(), owner: short(120), lastReviewed: z.string(),
  })
  .transform(blankToNull);

// ---- Design system ----

export const TOKEN = /^--[a-z0-9-]{1,60}$/;
const FONT_FAMILY = /^[A-Za-z0-9][A-Za-z0-9 -]{0,79}$/;
const unsafeCss = (s: string) => /[;{}<>]/.test(s);

export const designSchema = z
  .object({
    tokens: z.array(z.object({ name: z.string().trim(), value: z.string().trim(), group: z.string().trim() })).max(300, 'At most 300 tokens'),
    fonts: z
      .array(z.object({
        family: z.string().trim(), source: z.enum(['google', 'custom']), weights: z.array(z.number()), italic: z.boolean(),
        role: z.string(), fallback: z.string().trim(), url: z.string().trim(),
      }))
      .max(12, 'At most 12 fonts'),
    fontUrls: z.array(z.string().trim()).max(10, 'At most 10 stylesheet links'),
    baseCss: z.string(),
  })
  .superRefine((d, ctx) => {
    const seen = new Set<string>();
    d.tokens.forEach((t, i) => {
      if (!TOKEN.test(t.name)) ctx.addIssue({ code: 'custom', path: ['tokens', i, 'name'], message: 'A token is a CSS variable like --color-primary' });
      else if (seen.has(t.name)) ctx.addIssue({ code: 'custom', path: ['tokens', i, 'name'], message: 'This token is already defined' });
      seen.add(t.name);
      if (!t.value || t.value.length > 400) ctx.addIssue({ code: 'custom', path: ['tokens', i, 'value'], message: 'Give the token a value' });
      else if (unsafeCss(t.value)) ctx.addIssue({ code: 'custom', path: ['tokens', i, 'value'], message: 'A token value cannot contain ; { } < or >' });
    });
    d.fonts.forEach((f, i) => {
      if (!FONT_FAMILY.test(f.family)) ctx.addIssue({ code: 'custom', path: ['fonts', i, 'family'], message: 'A font name is letters, digits, spaces and hyphens' });
      if (unsafeCss(f.fallback)) ctx.addIssue({ code: 'custom', path: ['fonts', i, 'fallback'], message: 'A fallback cannot contain ; { } < or >' });
      if (f.source === 'custom' && !/^(https:\/\/\S+|\/\S*)$/.test(f.url)) ctx.addIssue({ code: 'custom', path: ['fonts', i, 'url'], message: 'Use an https link' });
    });
    d.fontUrls.forEach((u, i) => {
      if (!/^(https:\/\/\S+|\/\S*)$/.test(u)) ctx.addIssue({ code: 'custom', path: ['fontUrls', i], message: 'Use an https link' });
    });
  });
