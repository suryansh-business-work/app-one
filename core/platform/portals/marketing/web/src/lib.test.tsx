import { checkForm, mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { changeMembers, deleteRecord, duplicateAudience, enroll, enrollmentAction, list, num, str, switchSequence, analyticsPath, candidatesPath, membersPath, runsPath } from './api.ts';
import { addDays, networkName, plural, Problem, Status, today, useModule } from './common.tsx';
import { filterCount, groupsProblem, input, parseGroups, ruleProblem } from './filters.ts';
import { API, definition, member } from './fixtures.ts';
import { couponSchema, decisionSchema, linkSchema, moveSchema, policySchema, replySchema, safetySchema, sequenceSchema } from './schemas.ts';

describe('api helpers', () => {
  it('reads values defensively', () => {
    expect(str('a')).toBe('a');
    expect(str(1)).toBe('');
    expect(num(2)).toBe(2);
    expect(num(Number.NaN)).toBeNull();
    expect(num('2')).toBeNull();
    expect(list(['a', 1, 'b'])).toEqual(['a', 'b']);
    expect(list('a')).toEqual([]);
  });

  it('builds query strings only with what is given', () => {
    expect(membersPath('acme', 'l1', '', 2)).not.toContain('&q=');
    expect(membersPath('acme', 'l1', 'a b', 2)).toContain('&q=a%20b');
    expect(candidatesPath('acme', 'l1', '')).not.toContain('&q=');
    expect(candidatesPath('acme', 'l1', 'x')).toContain('&q=x');
    expect(analyticsPath('acme', '2026-01-01', '2026-01-31', [])).not.toContain('networks');
    expect(analyticsPath('acme', '2026-01-01', '2026-01-31', ['x', 'instagram'])).toContain('&networks=x%2Cinstagram');
    expect(runsPath('acme', '', 1)).toBe(`${API}/runs?page=1`);
    expect(runsPath('acme', 'failed', 1)).toBe(`${API}/runs?page=1&status=failed`);
  });

  it('calls the outreach and audience routes', async () => {
    const api = mockApi({
      [`POST ${API}/audiences/l1/duplicate`]: { list: { id: 'l2' } },
      [`POST ${API}/audiences/l1/members`]: { list: { id: 'l1' } },
      [`POST ${API}/sequences/s1/switch`]: { sequence: { id: 's1' } },
      [`POST ${API}/sequences/s1/enroll`]: { enrolled: 1, already: 0, skipped: 0, dryRun: false },
      [`POST ${API}/enrollments/e1/pause`]: {},
      'DELETE /api/o/acme/m/posts/p1': {},
    });
    await duplicateAudience('acme', 'l1', 'Copy');
    await changeMembers('acme', 'l1', { add: ['c1'] });
    await switchSequence('acme', 's1', true);
    await enroll('acme', 's1', { audience: 'l1' });
    await enrollmentAction('acme', 'e1', 'pause');
    await deleteRecord('acme', 'posts', { id: 'p1', version: 3 } as never).catch(() => undefined);
    expect(api.to(`POST ${API}/audiences/l1/duplicate`)[0]?.body).toMatchObject({ name: 'Copy' });
    expect(api.to(`POST ${API}/sequences/s1/switch`)[0]?.body).toEqual({ active: true });
    expect(api.to(`POST ${API}/sequences/s1/enroll`)[0]?.body).toMatchObject({ audience: 'l1' });
    expect(api.to(`POST ${API}/enrollments/e1/pause`)).toHaveLength(1);
  });
});

describe('common', () => {
  it('names networks and shows a dash for none', () => {
    expect(networkName('x')).toBe('X');
    expect(networkName('mastodon')).toBe('mastodon');
    expect(networkName(null)).toBe('—');
  });

  it('labels known, unknown and empty statuses', () => {
    render(<><Status value="published" /><Status value="weird" /><Status value="" /><Status value={3} /></>);
    expect(screen.getByText('Published')).toBeInTheDocument();
    expect(screen.getByText('weird')).toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('shows a problem without a retry', () => {
    render(<Problem error={new Error('Broken')} />);
    expect(screen.getByText('Broken')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('counts in words and dates', () => {
    expect(plural(1, 'person', 'people')).toBe('1 person');
    expect(plural(3, 'person', 'people')).toBe('3 people');
    expect(today(new Date(2026, 11, 13, 10))).toBe('2026-12-13');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('finds a module and refuses a missing one', () => {
    function Probe({ id }: Readonly<{ id: string }>) {
      try {
        return <span>{useModule(id).id}</span>;
      } catch (e) {
        return <span>{(e as Error).message}</span>;
      }
    }
    renderPage(<><Probe id="posts" /><Probe id="nope" /></>, { definition, session: member });
    expect(screen.getByText('posts')).toBeInTheDocument();
    expect(screen.getByText('The nope module is missing from the definition')).toBeInTheDocument();
  });
});

describe('filters', () => {
  it('knows what each comparison needs', () => {
    expect(input({ field: 'name', op: 'contains' })).toBe('value');
    expect(input({ field: 'stage', op: 'in' })).toBe('values');
    expect(input({ field: 'score', op: 'between' })).toBe('pair');
    expect(input({ field: 'createdAt', op: 'last_days' })).toBe('days');
    expect(input({ field: 'score', op: 'gte' })).toBe('number');
    expect(input({ field: 'name', op: 'set' })).toBeNull();
  });

  it('explains every unfinished filter', () => {
    expect(ruleProblem({ field: 'nope', op: 'in' })).toBe('Pick a filter');
    expect(ruleProblem({ field: 'name', op: 'gte' })).toBe('Pick how to compare it');
    expect(ruleProblem({ field: 'stage', op: 'in' })).toBe('Pick at least one value');
    expect(ruleProblem({ field: 'stage', op: 'in', values: ['new'] })).toBeNull();
    expect(ruleProblem({ field: 'name', op: 'contains' })).toBe('Type what to look for');
    expect(ruleProblem({ field: 'name', op: 'contains', value: 'a' })).toBeNull();
    expect(ruleProblem({ field: 'score', op: 'gte', value: 'x' })).toBe('Enter a number');
    expect(ruleProblem({ field: 'score', op: 'lte', value: '5' })).toBeNull();
    expect(ruleProblem({ field: 'score', op: 'between', values: ['5', '1'] })).toBe('Enter both numbers, smallest first');
    expect(ruleProblem({ field: 'score', op: 'between', values: ['1', '5'] })).toBeNull();
    expect(ruleProblem({ field: 'score', op: 'between' })).toBe('Enter both numbers, smallest first');
    expect(ruleProblem({ field: 'createdAt', op: 'between', values: ['2026-02-01', '2026-01-01'] })).toBe('Pick both dates, earliest first');
    expect(ruleProblem({ field: 'createdAt', op: 'between', values: ['2026-01-01', '2026-02-01'] })).toBeNull();
    expect(ruleProblem({ field: 'createdAt', op: 'between', values: ['x', '2026-02-01'] })).toBe('Pick both dates, earliest first');
    expect(ruleProblem({ field: 'createdAt', op: 'last_days', value: '0' })).toBe('Enter a whole number of days from 1 to 3650');
    expect(ruleProblem({ field: 'createdAt', op: 'last_days' })).toBe('Enter a whole number of days from 1 to 3650');
    expect(ruleProblem({ field: 'followUp', op: 'next_days', value: '7' })).toBeNull();
    expect(ruleProblem({ field: 'hasEmail', op: 'is_true' })).toBeNull();
  });

  it('points at the first unfinished filter and counts them', () => {
    const groups = [{ match: 'all' as const, rules: [{ field: 'name', op: 'set' }] }, { match: 'any' as const, rules: [{ field: 'name', op: 'set' }, { field: 'name', op: 'contains' }] }];
    expect(groupsProblem(groups)).toBe('Group 2, filter 2: Type what to look for');
    expect(groupsProblem(groups.slice(0, 1))).toBeNull();
    expect(filterCount(groups)).toBe(3);
  });

  it('reads saved filters, ignoring anything broken', () => {
    expect(parseGroups(undefined)).toEqual([]);
    expect(parseGroups('  ')).toEqual([]);
    expect(parseGroups('{')).toEqual([]);
    expect(parseGroups('{"a":1}')).toEqual([]);
    expect(parseGroups('[{"match":"all","rules":[]}]')).toHaveLength(1);
  });
});

const messages = (...form: Parameters<typeof checkForm>) => Object.values(checkForm(...form).errors);

describe('schemas', () => {
  it('checks links', () => {
    const ok = { label: 'Launch', destination: 'https://a.com', channel: 'other', channelOther: '', medium: 'other', mediumOther: '', code: 'ab' };
    expect(messages(linkSchema, ok)).toEqual(expect.arrayContaining(['Say what the channel is', 'Say what the medium is', 'Use 3 to 40 lowercase letters, digits and single hyphens for the link path']));
    expect(messages(linkSchema, { ...ok, channelOther: 'Zine', mediumOther: 'Print', code: '' })).toEqual([]);
  });

  it('checks domains one per line', () => {
    const base = { retentionDays: 90, blockedDomains: 'a.com\nb.com', ownDomains: 'a b', honourConsent: true };
    expect(messages(policySchema, base)).toEqual(['One domain per line, with no spaces']);
  });

  it('checks coupon dates', () => {
    const c = { code: 'save10', description: '', discountPct: 10, minOrder: null, maxUses: null, perUserLimit: null, validFrom: '2026-02-01', validUntil: '2026-01-01', active: true };
    expect(messages(couponSchema, c)).toEqual(['The coupon must end on or after the day it starts']);
    expect(messages(couponSchema, { ...c, validUntil: '' })).toEqual([]);
  });

  it('checks sequences', () => {
    const s = { name: 'Welcome', description: '', dailyLimit: 50, quietStart: 21, quietEnd: 8, stopOnReply: true };
    expect(messages(sequenceSchema, { ...s, steps: [{ kind: 'task', body: 'Call' }, { kind: 'wait', waitDays: '2' }] })).toEqual(['A sequence cannot end with a wait.']);
    expect(messages(sequenceSchema, { ...s, steps: [] })).toEqual(['Add at least one step.']);
    expect(checkForm(sequenceSchema, { ...s, steps: [{ kind: 'whatsapp', template: 'hi', params: '{name}\nShop', subject: 'left over' }, { kind: 'whatsapp', template: 'bye', params: '' }] }).value!.steps)
      .toEqual([{ kind: 'whatsapp', template: 'hi', params: ['{name}', 'Shop'] }, { kind: 'whatsapp', template: 'bye', params: [] }]);
  });

  it('checks replies per network', () => {
    expect(messages(replySchema('x'), { text: 'a'.repeat(281) })).toEqual(['A reply on X is at most 280 characters.']);
    expect(messages(replySchema('mastodon'), { text: 'a'.repeat(2201) })).toEqual(['A reply on this network is at most 2200 characters.']);
  });

  it('checks moves', () => {
    expect(messages(moveSchema, { how: 'time', to: '2000-01-01T00:00', unit: 'days' })).toEqual(['Pick a time in the future.']);
    expect(messages(moveSchema, { how: 'time', to: '', unit: 'days' })).toEqual(['Pick a time in the future.']);
    expect(messages(moveSchema, { how: 'time', to: '2999-01-01T00:00', unit: 'days' })).toEqual([]);
    expect(messages(moveSchema, { how: 'shift', amount: 366, unit: 'days' })).toHaveLength(1);
    expect(messages(moveSchema, { how: 'shift', amount: 8000, unit: 'hours' })).toEqual([]);
    expect(messages(moveSchema, { how: 'shift', amount: -30, unit: 'minutes' })).toEqual([]);
  });

  it('asks why the website campaigns are hidden, only while they are', () => {
    expect(messages(safetySchema, { off: true, reason: 'x', maxPerVisit: '2' })).toEqual(['Say why, so your team knows']);
    expect(messages(safetySchema, { off: false, reason: '', maxPerVisit: '2' })).toEqual([]);
  });

  it('asks for a note unless approved', () => {
    expect(messages(decisionSchema, { decision: 'rejected', note: '' })).toEqual(['Add a note so the requester knows why.']);
    expect(messages(decisionSchema, { decision: 'approved', note: '' })).toEqual([]);
  });
});
