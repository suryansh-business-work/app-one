import { check } from '@dashapp/platform-ui';
import { describe, expect, it } from 'vitest';
import { designSchema, emptyJob, jobForm, jobIssues, jobValues, linesOf, navSchema, pageSchema, pageSettingsSchema, settingsSchema, siteSchema, slugify, type JobForm } from './schemas.ts';

const moreSite = { ogImageUrl: '', ogTitle: '', ogDescription: '', twitterCard: '', keywords: '', jsonLd: '', headerFragment: '', footerFragment: '', hideFromSearch: false, blockedPaths: '' };
const valid: JobForm = { ...emptyJob, title: 'Backend Engineer', department: 'Tech', summary: 'Build it', description: 'All of it', location: 'Pune' };

describe('job post rules', () => {
  it('asks for every required field with the server’s words', () => {
    expect(jobIssues({ ...emptyJob, employmentType: '', workMode: '' })).toEqual({
      title: 'Job title is required', department: 'Department is required', summary: 'Summary is required', description: 'Description is required',
      employmentType: 'Employment type is required', workMode: 'Work mode is required', location: 'Location is required',
    });
    expect(jobIssues(valid)).toEqual({});
  });

  it('keeps lengths, whole numbers and ranges', () => {
    const e = jobIssues({ ...valid, title: 'x'.repeat(161), summary: 'y'.repeat(501), experienceMin: '1.5', openings: '10001', salaryMin: '-3', seoTitle: 's'.repeat(71) });
    expect(e).toMatchObject({
      title: 'Use 160 characters or fewer', summary: 'Use 500 characters or fewer', experienceMin: 'Enter a whole number',
      openings: 'Must be at most 10000', salaryMin: 'Enter a whole number', seoTitle: 'Use 70 characters or fewer',
    });
    expect(jobIssues({ ...valid, description: 'd'.repeat(10_001) }).description).toBe('Use 10000 characters or fewer');
  });

  it('wants the maximum at or above the minimum and a figure when the salary shows', () => {
    expect(jobIssues({ ...valid, experienceMin: '5', experienceMax: '2' }).experienceMax).toBe('Maximum experience cannot be below the minimum');
    expect(jobIssues({ ...valid, salaryMin: '90', salaryMax: '10' }).salaryMax).toBe('Maximum salary cannot be below the minimum');
    expect(jobIssues({ ...valid, showSalary: true }).salaryMin).toBe('Add a salary figure or hide the salary');
    expect(jobIssues({ ...valid, showSalary: true, salaryMax: '100' })).toEqual({});
  });

  it('checks currency, lists, HR email and phone', () => {
    const e = jobIssues({
      ...valid, salaryCurrency: 'inr', skills: Array.from({ length: 31 }, (_, i) => `s${i}`).join('\n'), benefits: 'b'.repeat(301),
      hrEmail: 'not-an-email', hrPhone: '12-34',
    });
    expect(e).toEqual({
      salaryCurrency: 'Currency is a three-letter code', skills: 'At most 30 lines', benefits: 'Each line can have at most 300 characters',
      hrEmail: 'Enter a valid HR email', hrPhone: 'HR contact must be digits with optional + prefix',
    });
  });

  it('sends trimmed values, numbers, lists one per line and the apply-by day’s end', () => {
    const values = jobValues({ ...valid, title: ' Backend Engineer ', slug: 'My Role!', salaryMin: '100', responsibilities: ' a \n\n b ', applyBy: '2027-01-31', hrEmail: '' });
    expect(values).toMatchObject({ title: 'Backend Engineer', slug: 'my-role', salaryMin: 100, salaryMax: null, responsibilities: 'a\nb', applyBy: '2027-01-31T23:59:59Z', hrEmail: null, published: true });
  });

  it('reads a saved job back into the form', () => {
    const f = jobForm({ title: 'T', salaryMin: 5, showSalary: true, applyBy: '2027-01-31T23:59:59Z' });
    expect(f).toMatchObject({ title: 'T', salaryMin: '5', showSalary: true, applyBy: '2027-01-31', salaryCurrency: 'INR', published: true });
  });

  it('makes web addresses and lines', () => {
    expect(slugify('  Senior Dev (Rust) ')).toBe('senior-dev-rust');
    expect(slugify('!!!')).toBe('');
    expect(linesOf('a\r\n \nb')).toEqual(['a', 'b']);
  });
});

describe('careers settings', () => {
  const base = { hrEmail: 'hr@acme.com', hrName: '', hrPhone: '', countryCode: 'IN', defaultExpiryDays: '30', showClosedJobs: false, showApplicantCount: false, requirePhone: true, requireResume: false, notifyHr: true, confirmApplicants: true };
  it('needs an HR email and keeps the rest in shape', () => {
    expect(check(settingsSchema, { ...base, hrEmail: '' }).errors).toEqual({ hrEmail: 'HR email is required' });
    expect(check(settingsSchema, { ...base, hrEmail: 'x', hrPhone: 'abc', countryCode: 'IND', defaultExpiryDays: '400' }).errors).toEqual({
      hrEmail: 'Enter a valid HR email', hrPhone: 'HR contact must be digits with optional + prefix', countryCode: 'Country code is two letters, like IN', defaultExpiryDays: 'At most 365 days',
    });
    expect(check(settingsSchema, { ...base, defaultExpiryDays: '2.5' }).errors).toEqual({ defaultExpiryDays: 'Enter a whole number' });
  });
  it('sends numbers and leaves blanks out', () => {
    expect(check(settingsSchema, base).value).toEqual({ ...base, hrName: null, hrPhone: null, defaultExpiryDays: 30 });
  });
});

describe('navigation, sites and pages', () => {
  it('takes site paths, web links, mail and phone links', () => {
    const link = { label: 'About', url: '/about', area: 'header', group: '', sortOrder: '', newTab: false, active: true };
    expect(check(navSchema, link).value).toEqual({ ...link, group: null, sortOrder: null });
    expect(check(navSchema, { ...link, url: 'mailto:hi@acme.com' }).ok).toBe(true);
    expect(check(navSchema, { ...link, label: '', url: 'javascript:alert(1)' }).errors).toEqual({
      label: 'Give the link a label', url: 'Use a site path like /about, an http(s) link, mailto: or tel:',
    });
  });
  it('checks a site and lists its domains', () => {
    const form = { name: 'Acme', key: 'acme', domains: 'acme.com, WWW.acme.com', active: true, faviconUrl: '', seoTitle: '', seoDescription: '', ...moreSite };
    expect(check(siteSchema, form).value).toMatchObject({ domains: ['acme.com', 'www.acme.com'], faviconUrl: null });
    expect(check(siteSchema, { ...form, key: 'Acme Site', domains: 'nope' }).errors).toEqual({
      key: 'A key is lowercase letters, digits and hyphens', domains: 'List domains like example.com, separated by commas',
    });
  });
  it('wants a lowercase path without a trailing slash', () => {
    expect(check(pageSchema, { title: 'About', path: '/About' }).value).toEqual({ title: 'About', path: '/about' });
    expect(check(pageSchema, { title: '', path: '/about/' }).errors).toEqual({ title: 'Give the page a title', path: 'A path looks like /about or /safety/tools: lowercase, no trailing slash' });
  });
});

describe('design system', () => {
  const design = { tokens: [], fonts: [], fontUrls: [], baseCss: '' };
  it('checks tokens, fonts and stylesheet links', () => {
    const errors = check(designSchema, {
      ...design,
      tokens: [{ name: '--brand', value: 'red', group: '' }, { name: '--brand', value: 'blue', group: '' }, { name: 'brand', value: 'x;}', group: '' }],
      fonts: [{ family: 'Inter;', source: 'custom', weights: [400], italic: false, role: 'body', fallback: '}', url: 'http://x' }],
      fontUrls: ['http://fonts.example.com'],
    }).errors;
    expect(errors).toEqual({
      'tokens.1.name': 'This token is already defined', 'tokens.2.name': 'A token is a CSS variable like --color-primary',
      'tokens.2.value': 'A token value cannot contain ; { } < or >', 'fonts.0.family': 'A font name is letters, digits, spaces and hyphens',
      'fonts.0.fallback': 'A fallback cannot contain ; { } < or >', 'fonts.0.url': 'Use an https link', 'fontUrls.0': 'Use an https link',
    });
    expect(check(designSchema, { ...design, tokens: [{ name: '--color-primary', value: '#4f46e5', group: 'color' }], fontUrls: ['/fonts.css'] }).ok).toBe(true);
  });
});

describe('the rest of the rules', () => {
  it('refuses a web address with no letters or digits', () => {
    expect(jobIssues({ ...valid, slug: '!!!' }).slug).toBe('Use letters and digits in the web address');
  });

  it('keeps a set phone and sends a blank closing period as none', () => {
    const base = { hrEmail: 'hr@acme.com', hrName: 'Meera', hrPhone: '+919876543210', countryCode: '', defaultExpiryDays: '', showClosedJobs: false, showApplicantCount: false, requirePhone: false, requireResume: false, notifyHr: true, confirmApplicants: true };
    expect(check(settingsSchema, base).value).toMatchObject({ hrName: 'Meera', hrPhone: '+919876543210', countryCode: null, defaultExpiryDays: null });
  });

  it('takes a link order as a whole number and refuses others', () => {
    const link = { label: 'About', url: '/about', area: 'header', group: 'Company', sortOrder: '3', newTab: false, active: true };
    expect(check(navSchema, link).value).toMatchObject({ group: 'Company', sortOrder: 3 });
    expect(check(navSchema, { ...link, sortOrder: '1.5' }).errors).toEqual({ sortOrder: 'Enter a whole number' });
    expect(check(navSchema, { ...link, sortOrder: '-1' }).errors).toEqual({ sortOrder: 'Enter a whole number' });
  });

  it('keeps a site’s favicon link', () => {
    const form = { name: 'Acme', key: 'acme', domains: '', active: true, faviconUrl: 'https://acme.com/icon.png', seoTitle: 'Acme', seoDescription: 'Shop', ...moreSite };
    expect(check(siteSchema, form).value).toMatchObject({ domains: [], faviconUrl: 'https://acme.com/icon.png', seoTitle: 'Acme', seoDescription: 'Shop' });
  });

  it('checks a page’s settings and keeps blank ones as none', () => {
    const form = {
      title: 'About', path: '/about', seoTitle: '', metaDescription: '', ogImageUrl: '', ogTitle: '', ogDescription: '', keywords: '', jsonLd: '{"a":1}',
      canonicalUrl: '', noindex: false, showHeader: true, showFooter: true, inNavigation: false, owner: '', lastReviewed: '',
    };
    expect(check(pageSettingsSchema, form).value).toMatchObject({ title: 'About', seoTitle: null, lastReviewed: null, jsonLd: '{"a":1}', noindex: false });
    expect(check(pageSettingsSchema, { ...form, metaDescription: 'x'.repeat(171), jsonLd: '{', canonicalUrl: '/about' }).errors).toEqual({
      metaDescription: 'Use 170 characters or fewer', jsonLd: 'This is not valid JSON', canonicalUrl: 'Use an http(s) link',
    });
  });

  it('takes a well-formed custom font', () => {
    const font = { family: 'Brand Sans', source: 'custom', weights: [400], italic: false, role: 'body', fallback: 'sans-serif', url: 'https://cdn.acme.com/brand.woff2' };
    expect(check(designSchema, { tokens: [], fonts: [font], fontUrls: [], baseCss: '' }).ok).toBe(true);
  });
});
