import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { TrackingRule } from './api.ts';
import { API, member, show, toast } from './fixtures.ts';
import { aboutOf, actionsFor, toInstant, toLocal, TrackingRules, verdictLine } from './TrackingRules.tsx';

const rule = (over: Partial<TrackingRule> = {}): TrackingRule => ({
  id: 'r1', scope: 'platform', match: 'ios', platform: '', action: 'leave-out', percent: null, enabled: true, startsAt: null, endsAt: null, reason: 'Broken release', updatedBy: 'olga@acme.com', updatedAt: '2026-12-01T10:00:00Z', state: 'active', ...over,
});
const soon = new Date(Date.now() + 5 * 86_400_000).toISOString();

async function choose(field: string, option: string) {
  await userEvent.click(screen.getByRole('combobox', { name: field }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

describe('TrackingRules', () => {
  it('knows what can be done with what', () => {
    expect([actionsFor('person'), actionsFor('version'), actionsFor('screen')]).toEqual([['leave-out', 'track'], ['leave-out', 'sample', 'track'], ['leave-out', 'sample']]);
    expect([aboutOf(rule()), aboutOf(rule({ match: 'watch' })), aboutOf(rule({ scope: 'everyone' })), aboutOf(rule({ scope: 'screen', match: 'Home' }))]).toEqual(['iPhone and iPad app', 'watch', 'Everyone', 'Home']);
    expect([verdictLine({ tracked: true, percent: 100, because: [] }), verdictLine({ tracked: true, percent: 20, because: [] }), verdictLine({ tracked: false, percent: 100, because: [] })]).toEqual(['Tracked.', 'Tracked for 20% of the visitors.', 'Not tracked.']);
    expect(toInstant(toLocal('2026-12-01T10:30:00Z'))).toBe('2026-12-01T10:30:00.000Z');
    expect([toLocal(null), toInstant('')]).toEqual(['', null]);
  });

  it('shows the rules, and adds one that leaves an event out', async () => {
    const list = { rules: [rule(), rule({ id: 'r2', scope: 'version', match: '1.4.*', platform: 'android', action: 'sample', percent: 20, endsAt: soon, state: 'off' })] };
    const api = mockApi({ [`GET ${API}/rules`]: list, [`POST ${API}/rules`]: rule({ id: 'r3' }) });
    show(<TrackingRules title="Tracking rules" />);
    const table = await screen.findByRole('table', { name: 'Tracking rules' });
    expect(within(table).getByText('20% of the visitors')).toBeInTheDocument();
    expect(within(table).getByText('An app version · Android app')).toBeInTheDocument();
    expect(within(table).getByText('Switched off')).toBeInTheDocument();
    const search = screen.getByRole('searchbox');
    await userEvent.type(search, 'switched off');
    await waitFor(() => expect(within(table).queryByText('iPhone and iPad app')).not.toBeInTheDocument());
    expect(within(table).getByText('Switched off')).toBeInTheDocument();
    await userEvent.clear(search);
    expect(await within(table).findByText('iPhone and iPad app')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New rule' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('Say which one')).toBeInTheDocument();
    expect(screen.getByText('Say why')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Which one' }), 'scroll');
    await userEvent.type(screen.getByRole('textbox', { name: 'Why' }), 'Too many');
    await userEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    await toast('Rule saved. It holds for events from now on.');
    expect(api.to(`POST ${API}/rules`)[0]!.body).toEqual({ scope: 'event', match: 'scroll', platform: '', action: 'leave-out', percent: null, enabled: true, startsAt: null, endsAt: null, reason: 'Too many' });
    expect(api.to(`GET ${API}/rules`)).toHaveLength(2);
  });

  it('follows one person only for some days, and samples everyone', async () => {
    const api = mockApi({ [`GET ${API}/rules`]: { rules: [] }, [`POST ${API}/rules`]: rule() });
    show(<TrackingRules title="Tracking rules" />);
    expect(await screen.findByText(/No rules: everybody/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New rule' }));
    await choose('About', 'A platform');
    await choose('Platform', 'Website');
    await choose('What happens', 'Track in full');
    await choose('About', 'One person');
    await userEvent.type(screen.getByRole('textbox', { name: 'Which one' }), 'u-1');
    expect(screen.getByText('At most 30 days.')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Why' }), 'Debugging');
    await userEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('Following one person ends within 30 days')).toBeInTheDocument();
    await choose('About', 'Everyone');
    expect(screen.queryByRole('textbox', { name: 'Which one' })).not.toBeInTheDocument();
    await choose('What happens', 'Track only a part');
    const part = screen.getByRole('textbox', { name: 'Part of the visitors (%)' });
    await userEvent.clear(part);
    await userEvent.type(part, '0');
    await userEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('Use 1 to 99 percent.')).toBeInTheDocument();
    await userEvent.clear(part);
    await userEvent.type(part, '25');
    await userEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    await waitFor(() => expect(api.to(`POST ${API}/rules`)[0]?.body).toMatchObject({ scope: 'everyone', match: '', action: 'sample', percent: 25 }));
  });

  it('changes and deletes a rule', async () => {
    const old = rule({ action: 'sample', percent: 30, startsAt: '2026-12-01T10:00:00.000Z' });
    const api = mockApi({ [`GET ${API}/rules`]: { rules: [old] }, [`PUT ${API}/rules/r1`]: old, [`DELETE ${API}/rules/r1`]: { rules: [] } });
    show(<TrackingRules title="Tracking rules" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Change iPhone and iPad app' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Switched on' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    await waitFor(() => expect(api.to(`PUT ${API}/rules/r1`)[0]?.body).toMatchObject({ enabled: false, percent: 30, startsAt: '2026-12-01T10:00:00.000Z' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Change iPhone and iPad app' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const remove = async (answer: string) => {
      await userEvent.click(await screen.findByRole('button', { name: 'Delete iPhone and iPad app' }));
      await userEvent.click(within(await screen.findByRole('dialog', { name: 'Delete this rule?' })).getByRole('button', { name: answer }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    };
    await remove('Cancel');
    expect(api.to(`DELETE ${API}/rules/r1`)).toHaveLength(0);
    await remove('Delete');
    await toast('Rule deleted.');
    api.set(`DELETE ${API}/rules/r1`, { status: 404, body: { error: 'This rule is gone. Reload the page.' } });
    await remove('Delete');
    expect(await screen.findByText('This rule is gone. Reload the page.')).toBeInTheDocument();
  });

  it('says what would be tracked, and why', async () => {
    const api = mockApi({ [`GET ${API}/rules`]: { rules: [] }, [`GET ${API}/rules/effective`]: { tracked: false, percent: 100, because: ['Platform ios: left out'] } });
    show(<TrackingRules title="Tracking rules" />);
    await userEvent.click(screen.getByRole('tab', { name: 'Check' }));
    await choose('Platform', 'iPhone and iPad app');
    await userEvent.type(screen.getByRole('textbox', { name: 'App version' }), '2.0');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Not tracked.')).toBeInTheDocument();
    expect(screen.getByText('Platform ios: left out')).toBeInTheDocument();
    expect(api.to(`GET ${API}/rules/effective`)[0]!.query.get('version')).toBe('2.0');
    api.set(`GET ${API}/rules/effective`, { tracked: true, percent: 100, because: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('No rule is about it.')).toBeInTheDocument();
  });

  it('is for who may change the tracking', async () => {
    const api = mockApi({ [`GET ${API}/my-rights`]: { rights: ['people'], manages: false }, [`GET ${API}/rules`]: { rules: [] } });
    const { unmount } = show(<TrackingRules title="Tracking rules" />, member);
    expect(await screen.findByText(/Only owners, admins and people they gave access to/)).toBeInTheDocument();
    unmount();
    api.set(`GET ${API}/my-rights`, { rights: ['settings'], manages: false });
    show(<TrackingRules title="Tracking rules" />, member);
    expect(await screen.findByRole('button', { name: 'New rule' })).toBeInTheDocument();
  });
});
