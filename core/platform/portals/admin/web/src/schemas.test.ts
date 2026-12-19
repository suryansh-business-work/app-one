import { check } from '@dashapp/platform-ui';
import { describe, expect, it } from 'vitest';
import { accessSchema, badgeSchema, brandingSchema, categorySchema, giveSchema, isEmail, isHttpUrl, keyOf, profileSchema, requestSchema } from './schemas.ts';

const badge = { title: 'Helper', description: '', condition: 'manual', threshold: null, role: null, category: null, active: true };
const branding = {
  appName: 'Acme', tagline: '', primaryColor: '', accentColor: '', primaryColorDark: '', accentColorDark: '', colorMode: 'system', fontFamily: 'inter', supportEmail: '', supportPhone: '',
  website: '', termsUrl: '', privacyUrl: '', emailFooter: '',
};

describe('Admin form rules', () => {
  it('asks for portals only for a plain member, and for a reason always', () => {
    const ask = { email: ' Asha@Acme.com ', name: '', role: 'member', portals: [] as string[], reason: 'ok' };
    expect(check(accessSchema, ask).errors).toEqual({ reason: 'Say why, in a few words', portals: 'Choose at least one portal' });
    expect(check(accessSchema, { ...ask, role: 'admin', reason: 'Leads the team' }).value).toMatchObject({ email: 'asha@acme.com' });
    expect(check(accessSchema, { ...ask, role: 'boss' }).ok).toBe(false);
  });

  it('checks the details someone types', () => {
    const form = { name: 'Asha', phone: '', whatsapp: '+91 98765 43210', city: '', bio: '' };
    expect(check(profileSchema, form).ok).toBe(true);
    expect(Object.keys(check(profileSchema, { ...form, phone: '12', name: 'x'.repeat(121) }).errors)).toEqual(['name', 'phone']);
  });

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

  it('takes an icon by name or by address, and nothing that runs', () => {
    const card = { name: 'Arts', description: '', icon: 'brush', iconDark: '', sortOrder: 0, active: true };
    expect(check(categorySchema, card).ok).toBe(true);
    expect(check(categorySchema, { ...card, iconDark: 'https://acme.com/a.png' }).ok).toBe(true);
    expect(Object.keys(check(categorySchema, { ...card, icon: 'javascript:alert(1)' }).errors)).toEqual(['icon']);
  });

  it('asks who gets a badge and why, and what a request is about', () => {
    expect(Object.keys(check(giveSchema, { badge: '', email: '', reason: '' }).errors).sort()).toEqual(['badge', 'email', 'reason']);
    expect(check(requestSchema, { title: ' a ' }).errors).toEqual({ title: 'Say what you ask for' });
  });

  it('checks the support email of the branding', () => {
    const wrong = check(brandingSchema, { ...branding, supportEmail: 'help' });
    expect(wrong.ok ? {} : wrong.errors).toEqual({ supportEmail: 'Enter a valid email address' });
    expect(check(brandingSchema, { ...branding, supportEmail: 'help@acme.com', website: 'https://acme.com' }).ok).toBe(true);
  });
});
