import { formatValue } from '@dashapp/platform-ui';
import { describe, expect, it } from 'vitest';
import { str, variablesOf, varsOf } from './api.ts';
import { CallsDashboard } from './CallsDashboard.tsx';
import { categoryLabel, count, ms } from './common.tsx';
import { custom } from './custom.tsx';
import { EmailDashboard } from './EmailDashboard.tsx';
import { EmailLogs } from './Logs.tsx';
import { EmailTemplates } from './EmailTemplates.tsx';
import { definition } from './fixtures.ts';
import { Fragments } from './Fragments.tsx';
import { MailPreferences } from './MailPreferences.tsx';
import { OtpAnalytics } from './OtpAnalytics.tsx';
import { SlackWorkspace } from './SlackWorkspace.tsx';

describe('reading stored values', () => {
  it("reads a template's variables, or none when absent or broken", () => {
    expect(variablesOf('[{"key":"name","sample":"Asha"},{"nokey":1},null,"x"]')).toEqual([{ key: 'name', sample: 'Asha' }]);
    expect(variablesOf(undefined)).toEqual([]);
    expect(variablesOf('  ')).toEqual([]);
    expect(variablesOf('{"key":"name"}')).toEqual([]);
    expect(variablesOf('[{')).toEqual([]);
  });

  it("reads a message's variables as text, or none when absent or broken", () => {
    expect(varsOf('{"name":"Asha","count":3,"tags":["a"]}')).toEqual({ name: 'Asha', count: '3', tags: '["a"]' });
    expect(varsOf(null)).toEqual({});
    expect(varsOf('')).toEqual({});
    expect(varsOf('[1,2]')).toEqual({});
    expect(varsOf('null')).toEqual({});
    expect(varsOf('"text"')).toEqual({});
    expect(varsOf('{oops')).toEqual({});
    expect(str(5)).toBe('');
  });
});

describe('figures and labels', () => {
  it('shows a dash for a missing figure', () => {
    expect(count(null)).toBe('—');
    expect(count(undefined)).toBe('—');
    expect(count(1200)).toBe(formatValue(1200, 'number'));
    expect(ms(null)).toBe('—');
    expect(ms(undefined)).toBe('—');
    expect(ms(1234.4)).toBe(`${formatValue(1234, 'number')} ms`);
  });

  it('names known categories and keeps unknown ones as they are', () => {
    expect(categoryLabel('authentication')).toBe('Sign-in and security');
    expect(categoryLabel('promotions')).toBe('promotions');
  });

  it('gives each custom section its page', () => {
    expect(custom).toMatchObject({
      'email-dashboard': EmailDashboard, 'email-templates': EmailTemplates, fragments: Fragments, 'email-logs': EmailLogs,
      'mail-preferences': MailPreferences, slack: SlackWorkspace, 'otp-analytics': OtpAnalytics, 'calls-dashboard': CallsDashboard,
    });
    expect(Object.keys(custom).sort()).toEqual(definition.sections.filter((s) => s.kind === 'custom').map((s) => s.id).sort());
  });
});
