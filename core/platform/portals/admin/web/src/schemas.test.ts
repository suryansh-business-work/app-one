import { check } from '@dashapp/platform-ui';
import { describe, expect, it } from 'vitest';
import { badgeSchema, brandingSchema, isEmail, isHttpUrl, keyOf } from './schemas.ts';

const badge = { title: 'Helper', description: '', condition: 'manual', threshold: null, role: null, category: null, active: true };
const branding = {
  appName: 'Acme', tagline: '', primaryColor: '', accentColor: '', colorMode: 'system', fontFamily: 'inter', supportEmail: '', supportPhone: '',
  website: '', termsUrl: '', privacyUrl: '', emailFooter: '',
};

describe('Admin form rules', () => {
  it('accepts only web addresses with a host', () => {
    expect(isHttpUrl('https://acme.com')).toBe(true);
    expect(isHttpUrl('http://acme.com/terms')).toBe(true);
    expect(isHttpUrl('ftp://acme.com')).toBe(false);
    expect(isHttpUrl('not a url')).toBe(false);
    expect(isEmail('a@b.co')).toBe(true);
    expect(isEmail('a@b')).toBe(false);
  });

  it('makes a key from a name', () => {
    expect(keyOf('Café Owners!')).toBe('cafe-owners');
  });

  it('asks a badge only for what its condition needs', () => {
    expect(check(badgeSchema, badge).ok).toBe(true);
    const tenure = check(badgeSchema, { ...badge, condition: 'tenure-days', threshold: 1.5 });
    expect(tenure.ok ? {} : tenure.errors).toEqual({ threshold: 'Enter a whole number from 1 to 100000' });
    expect(check(badgeSchema, { ...badge, condition: 'tenure-days', threshold: 30 }).ok).toBe(true);
    const category = check(badgeSchema, { ...badge, condition: 'category-activity', threshold: 3 });
    expect(category.ok ? {} : category.errors).toEqual({ category: 'Choose the category' });
    expect(check(badgeSchema, { ...badge, condition: 'category-activity', threshold: 3, category: 'c1' }).ok).toBe(true);
    expect(check(badgeSchema, { ...badge, condition: 'role-granted', role: 'r1' }).ok).toBe(true);
  });

  it('checks the support email of the branding', () => {
    const wrong = check(brandingSchema, { ...branding, supportEmail: 'help' });
    expect(wrong.ok ? {} : wrong.errors).toEqual({ supportEmail: 'Enter a valid email address' });
    expect(check(brandingSchema, { ...branding, supportEmail: 'help@acme.com', website: 'https://acme.com' }).ok).toBe(true);
  });
});
