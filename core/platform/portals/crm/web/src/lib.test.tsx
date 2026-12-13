import type { PortalDefinition } from '@dashapp/platform-ui';
import { renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { customOf, filterQuery, fixed, num, percent, str } from './api.ts';
import { bandTone, Bars, labelOf, LeadTypeSelect, QualificationChip, sliceLabel, StageChip } from './common.tsx';
import { custom } from './custom.tsx';
import { emailsFromCsv, MAX_BULK } from './EmailVerifier.tsx';
import { definition, member } from './fixtures.ts';
import { mapRows } from './Import.tsx';

describe('Small readers', () => {
  it('reads strings and finite numbers only', () => {
    expect(str('a')).toBe('a');
    expect(str(1)).toBe('');
    expect(num(2)).toBe(2);
    expect(num(Number.NaN)).toBeNull();
    expect(num('2')).toBeNull();
  });

  it('reads custom values from JSON text, and nothing from anything else', () => {
    expect(customOf('{"seats":40}')).toEqual({ seats: 40 });
    expect(customOf(undefined)).toEqual({});
    expect(customOf('  ')).toEqual({});
    expect(customOf('[1]')).toEqual({});
    expect(customOf('null')).toEqual({});
    expect(customOf('7')).toEqual({});
    expect(customOf('{oops')).toEqual({});
  });

  it('shows rates and numbers, and a dash for missing data', () => {
    expect(percent(0.256)).toBe('26%');
    expect(percent(null)).toBe('—');
    expect(percent(undefined)).toBe('—');
    expect(fixed(3.25)).toBe('3.3');
    expect(fixed(2, 0)).toBe('2');
    expect(fixed(undefined)).toBe('—');
  });

  it('builds a query without the empty values', () => {
    expect(filterQuery({ type: 'business', q: '', x: undefined })).toBe('?type=business');
    expect(filterQuery({ q: '' })).toBe('');
  });
});

describe('Shared pieces', () => {
  it('labels values by their option, or shows the value', () => {
    expect(labelOf([{ value: 'a', label: 'A' }], 'a')).toBe('A');
    expect(labelOf([], 'b')).toBe('b');
  });

  it('maps band tones and dashboard keys', () => {
    expect(['success', 'warning', 'error', 'info'].map(bandTone)).toEqual(['good', 'warn', 'bad', 'neutral']);
    expect(['__none', '__other', 'Pune'].map(sliceLabel)).toEqual(['Not set', 'Others', 'Pune']);
  });

  it('shows stage and qualification chips, with a fallback for unknown values', () => {
    renderPage(<><StageChip name="Odd" tone="purple" /><QualificationChip value={3} /><QualificationChip value="maybe" /><QualificationChip value="qualified" /></>, { session: member, definition });
    expect(screen.getByText('Odd')).toBeInTheDocument();
    expect(screen.getAllByText('Not scored')).toHaveLength(2);
    expect(screen.getByText('Qualified')).toBeInTheDocument();
  });

  it('draws bars, or says there is nothing to show', () => {
    renderPage(<><Bars label="Cities" rows={[{ key: 'p', label: 'Pune', count: 3 }]} /><Bars label="Empty" rows={[]} /></>, { session: member, definition });
    expect(screen.getByRole('list', { name: 'Cities' })).toHaveTextContent('Pune3');
    expect(screen.getByText('Nothing to show yet.')).toBeInTheDocument();
  });

  it('offers no lead types when the definition has none', async () => {
    const noLeads: PortalDefinition = { ...definition, modules: definition.modules.filter((m) => m.id !== 'leads') };
    const noField: PortalDefinition = { ...definition, modules: definition.modules.map((m) => (m.id === 'leads' ? { ...m, fields: m.fields.filter((f) => f.key !== 'leadType') } : m)) };
    for (const def of [noLeads, noField]) {
      const { unmount } = renderPage(<LeadTypeSelect all value="" onChange={() => undefined} />, { session: member, definition: def });
      await userEvent.click(screen.getByRole('combobox', { name: 'Lead type' }));
      expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['All lead types']);
      unmount();
    }
  });

  it('has a page for every custom section', () => {
    expect(Object.keys(custom).sort()).toEqual([
      'broadcasts', 'custom-fields', 'email-settings', 'email-verifier', 'funnel', 'import', 'lead-stages', 'leads-dashboard',
      'move-leads', 'pipeline', 'quality', 'quality-settings', 'reminders', 'research',
    ]);
    expect(Object.values(custom).every((page) => typeof page === 'function')).toBe(true);
  });
});

describe('File helpers', () => {
  it('maps short rows and skips columns that are not in the file', () => {
    expect(mapRows([['Blue']], ['name', 'city'], { name: 'name', city: 'city', phone: 'Phone' })).toEqual([{ name: 'Blue', city: '' }]);
  });

  it('refuses an empty file, an empty email column and too many emails', () => {
    expect(emailsFromCsv('').error).toBe('No email column found. Name a column "email".');
    expect(emailsFromCsv('email\n,\n').error).toBe('The email column is empty.');
    expect(emailsFromCsv('name,email\nAsha\nRavi,Ravi@X.com')).toEqual({ emails: ['ravi@x.com'], error: null });
    const many = Array.from({ length: MAX_BULK + 1 }, (_, i) => `p${i}@acme.com`).join('\n');
    expect(emailsFromCsv(`email\n${many}`)).toEqual({ emails: [], error: `Check at most ${MAX_BULK} emails at a time.` });
  });
});
