import { renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { isSigned, jsonList, num, str } from './api.ts';
import { Confirm, OptionField, toneOf, useLabel, useModule } from './common.tsx';
import { custom } from './custom.tsx';
import { definition, member, nda, signedNda } from './fixtures.ts';
import { appealSchema, grievanceSchema, phoneOk, policySchema } from './schemas.ts';

function Label({ value }: Readonly<{ value: unknown }>) {
  const label = useLabel('appeals', 'reason');
  return <span>[{label(value)}]</span>;
}

function Plain({ value }: Readonly<{ value: unknown }>) {
  const label = useLabel('appeals', 'message');
  return <span>({label(value)})</span>;
}

function Missing() {
  useModule('nothing');
  return null;
}

describe('Shared pieces', () => {
  it('registers every custom section of the portal', () => {
    expect(Object.keys(custom).sort()).toEqual(['acceptance-log', 'appeals', 'consents', 'contracts', 'documents', 'grievance-officer', 'grievances', 'policies']);
  });

  it('labels a select value, keeps an unknown text and blanks anything else', () => {
    renderPage(<><Label value="incorrect" /><Label value="made-up" /><Label value={7} /></>, { definition, session: member });
    expect(screen.getByText('[This is a mistake]')).toBeInTheDocument();
    expect(screen.getByText('[made-up]')).toBeInTheDocument();
    expect(screen.getByText('[]')).toBeInTheDocument();
  });

  it('keeps the text of a field that has no options', () => {
    renderPage(<Plain value="Free text" />, { definition, session: member });
    expect(screen.getByText('(Free text)')).toBeInTheDocument();
  });

  it('refuses a module the portal does not have', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderPage(<Missing />, { definition, session: member })).toThrow('The Legal portal has no nothing module');
  });

  it('labels an option field by its field, or by its key when the field is unknown', async () => {
    const onChange = vi.fn();
    renderPage(
      <>
        <OptionField module="appeals" field="reason" value="" onChange={onChange} />
        <OptionField module="appeals" field="nope" value="" onChange={onChange} error="Pick one" />
      </>,
      { definition, session: member },
    );
    expect(screen.getByText('Pick one')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: /nope/ }));
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('combobox', { name: /Appeal reason/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'This is a mistake' }));
    expect(onChange).toHaveBeenCalledWith('incorrect');
  });

  it('confirms before acting', async () => {
    const onConfirm = vi.fn(async () => {});
    renderPage(<Confirm title="Sure?" confirmLabel="Go" danger onConfirm={onConfirm} onClose={() => {}}>It cannot be undone.</Confirm>, { definition, session: member });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('It cannot be undone.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Go' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('tones the statuses it knows', () => {
    expect(toneOf('status', 'signed')).toBe('good');
    expect(toneOf('status', 'whatever')).toBeUndefined();
  });

  it('reads record values safely', () => {
    expect(str('a')).toBe('a');
    expect(str(1)).toBe('');
    expect(num(2)).toBe(2);
    expect(num(Number.NaN)).toBeNull();
    expect(num('2')).toBeNull();
    expect(jsonList('[{"a":1}]')).toEqual([{ a: 1 }]);
    expect(jsonList('{"a":1}')).toEqual([]);
    expect(jsonList('not json')).toEqual([]);
    expect(jsonList('  ')).toEqual([]);
    expect(jsonList(null)).toEqual([]);
    expect(isSigned(signedNda)).toBe(true);
    expect(isSigned(nda)).toBe(false);
  });
});

describe('Form rules', () => {
  const policy = {
    title: 'Privacy', slug: 'privacy', category: 'privacy', policyType: '', revision: '', status: 'draft', requiresAcceptance: true,
    sortOrder: '', effectiveDate: '', nextReview: '', owner: '', url: '', content: '',
  };

  it('takes a policy link only with http(s)', () => {
    expect(policySchema.safeParse({ ...policy, url: 'https://acme.com/privacy' }).success).toBe(true);
    expect(policySchema.safeParse({ ...policy, url: 'acme.com' }).success).toBe(false);
    expect(policySchema.safeParse({ ...policy, sortOrder: 'x' }).success).toBe(false);
  });

  it('needs a phone for a grievance that did not come by email, and checks one given', () => {
    const g = { name: 'Ravi', email: 'ravi@x.com', phone: '', address: '', supportTicketRef: '', subject: 'Refund', description: 'No refund', raisedVia: 'email' };
    expect(grievanceSchema.safeParse(g).success).toBe(true);
    expect(grievanceSchema.safeParse({ ...g, raisedVia: 'phone' }).success).toBe(false);
    expect(grievanceSchema.safeParse({ ...g, raisedVia: 'phone', phone: '+91 98765 43210' }).success).toBe(true);
    expect(phoneOk('1234567890123456')).toBe(false);
  });

  it('takes appeal points only above zero', () => {
    const a = { subject: 'S', account: '', accountType: 'customer', appellantName: '', appellantEmail: 'c@x.com', action: 'deduction', points: '0', remark: '', actionDate: '', reason: 'incorrect', message: 'm' };
    expect(appealSchema.safeParse(a).success).toBe(false);
    expect(appealSchema.safeParse({ ...a, points: '3', actionDate: '2026-12-01' }).success).toBe(true);
    expect(appealSchema.safeParse({ ...a, points: '', actionDate: 'yesterday' }).success).toBe(false);
  });
});
