import { mockApi, renderPage, type ApiCall } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { config, CRM, definition, member, owner } from '../fixtures.ts';
import type { QualityConfig, QualityModel, QualitySettingsAnswer } from './api.ts';
import { move, subState, totalState, weightTotal } from './ConfigForm.tsx';
import { publishHint, QualitySettingsPage } from './QualitySettingsPage.tsx';

vi.setConfig({ testTimeout: 30_000 });

const MODEL = `${CRM}/quality/model`;
const published: QualityModel = {
  id: 'q1', leadType: 'leads', version: 1, status: 'published', changeNote: 'First model', revision: 1, config,
  createdBy: 'owner@acme.com', updatedBy: null, publishedBy: 'owner@acme.com', publishedAt: '2026-12-01T10:00:00Z', updatedAt: null, weightageTotal: 100,
};
const draft: QualityModel = { ...published, id: 'q2', version: 2, status: 'draft', revision: 5, changeNote: '', publishedAt: null, publishedBy: null, updatedBy: 'owner@acme.com', updatedAt: '2026-12-02T10:00:00Z' };
const answer = (canManage: boolean, withDraft = false): QualitySettingsAnswer => ({
  leadType: null, own: true, leadTypes: [{ value: 'business', label: 'Business', own: false }, { value: 'creator', label: 'Creator', own: false }],
  published, draft: withDraft ? draft : null, versions: withDraft ? [draft, published] : [published],
  autoChecks: ['none', 'crm-uniqueness', 'has-phone', 'maps-reviews-min'], thresholdChecks: ['maps-reviews-min'],
  limits: { criteria: 30, subCriteria: 12, bands: 8, name: 80, guidance: 300, note: 300 }, canManage,
});
const events = { events: [{ id: 'e1', kind: 'config-publish', lead: null, trigger: null, via: 'manual', by: 'owner@acme.com', at: '2026-12-01T10:00:00Z', version: 1, note: 'First model', scoreBefore: null, scoreAfter: null, delta: null, classification: null, qualification: null, items: null, detail: null }] };
const totalOf = (c: QualityConfig) => c.criteria.filter((x) => x.enabled).reduce((t, x) => t + x.weightage, 0);
const validator = ({ body }: ApiCall) => {
  const c = (body as { config: QualityConfig }).config;
  const total = totalOf(c);
  return { issues: total === 100 ? [] : [{ path: 'criteria.0.weightage', code: 'weightage_total', message: `Weightages add up to ${total}; they must add up to 100.`, amount: total }], total, config: c };
};

describe('the scoring model form helpers', () => {
  it('adds up the weightage, states the total and sub-total, and moves rows', () => {
    expect(weightTotal(config)).toBe(100);
    expect(weightTotal({ ...config, criteria: config.criteria.map((c, i) => ({ ...c, enabled: i === 0 })) })).toBe(40);
    expect(totalState(100).severity).toBe('success');
    expect(totalState(90).text).toBe('Total weightage: 90%. Allocate the remaining 10% before publishing.');
    expect(totalState(120).severity).toBe('error');
    expect(totalState(Number.NaN).severity).toBe('info');
    expect(subState(config.criteria[1]!).severity).toBe('success');
    expect(subState({ ...config.criteria[1]!, weightage: 50 }).severity).toBe('error');
    expect(subState({ ...config.criteria[1]!, weightage: 70 }).text).toBe('Sub-criteria points: 60 of 70.');
    expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(publishHint(0)).toBe('Ready to publish.');
    expect(publishHint(1)).toBe('1 problem to fix before publishing.');
    expect(publishHint(3)).toBe('3 problems to fix before publishing.');
  });
});

describe('Lead quality score settings', () => {
  it('is read-only for members, with versions and the change log', async () => {
    mockApi({ [`GET ${MODEL}`]: answer(false), [`GET ${MODEL}/changes`]: events });
    renderPage(<QualitySettingsPage title="Lead quality score" />, { session: member, definition });
    expect(await screen.findByText('Read only')).toBeInTheDocument();
    expect(screen.getByText(/Published version 1 .* by owner@acme.com: First model/)).toBeInTheDocument();
    expect(screen.getByText('Weightage adds up to 100%.')).toBeInTheDocument();
    expect(screen.getByText('No draft.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
    expect(screen.getAllByLabelText(/^Weightage/)[0]).toBeDisabled();
    const versions = screen.getByRole('table', { name: 'Model versions' });
    expect(within(versions).getByText('v1')).toBeInTheDocument();
    expect(within(versions).queryByRole('button', { name: 'Restore version 1' })).not.toBeInTheDocument();
    expect(await within(screen.getByRole('table', { name: 'Change log' })).findByText('Published')).toBeInTheDocument();
  });

  it('starts a draft from the published version', async () => {
    const api = mockApi({ [`GET ${MODEL}`]: answer(true), [`GET ${MODEL}/changes`]: events, [`POST ${MODEL}/versions/1/draft`]: { draft, from: 1 }, [`POST ${CRM}/quality/validate`]: validator });
    renderPage(<QualitySettingsPage title="Lead quality score" />, { session: owner, definition });
    const edit = await screen.findByRole('button', { name: 'Edit' });
    api.set(`GET ${MODEL}`, answer(true, true));
    await userEvent.click(edit);
    expect(await screen.findByRole('button', { name: 'Save draft' })).toBeInTheDocument();
    expect(api.to(`POST ${MODEL}/versions/1/draft`)).toHaveLength(1);
    expect(screen.getByText('Draft v2')).toBeInTheDocument();
  });

  it('checks the draft as it is typed and saves it', async () => {
    const api = mockApi({
      [`GET ${MODEL}`]: answer(true, true), [`GET ${MODEL}/changes`]: events, [`POST ${CRM}/quality/validate`]: validator,
      [`PUT ${MODEL}/draft`]: { draft: { ...draft, revision: 6 } },
    });
    renderPage(<QualitySettingsPage title="Lead quality score" />, { session: owner, definition });
    const weights = await screen.findAllByLabelText(/^Weightage/);
    await userEvent.clear(weights[0]!);
    await userEvent.type(weights[0]!, '30');
    expect(await screen.findByText('Weightages add up to 90; they must add up to 100.')).toBeInTheDocument();
    expect(screen.getByText('Total weightage: 90%. Allocate the remaining 10% before publishing.')).toBeInTheDocument();
    expect(screen.getByText('1 problem to fix before publishing.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Change note'), 'Less on duplicates');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Draft saved.')).toBeInTheDocument();
    const body = api.to(`PUT ${MODEL}/draft`)[0]?.body as { config: QualityConfig; changeNote: string; revision: number };
    expect(body.config.criteria[0]?.weightage).toBe(30);
    expect(body).toMatchObject({ changeNote: 'Less on duplicates', revision: 5 });
  });

  it('edits criteria, sub-criteria, thresholds, qualification and bands', async () => {
    const api = mockApi({ [`GET ${MODEL}`]: answer(true, true), [`GET ${MODEL}/changes`]: events, [`POST ${CRM}/quality/validate`]: validator, [`PUT ${MODEL}/draft`]: { draft } });
    renderPage(<QualitySettingsPage title="Lead quality score" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Move Reachable contact up' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add criterion' }));
    const card = screen.getByLabelText('Criterion criterion 3');
    await userEvent.type(within(card).getByLabelText(/^Name/), 'Maps');
    await userEvent.click(within(screen.getByLabelText('Criterion Maps')).getByRole('combobox', { name: 'Automatic check' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Maps listing has at least N reviews' }));
    expect(within(screen.getByLabelText('Criterion Maps')).getByLabelText('Minimum reviews')).toHaveValue(1);
    await userEvent.click(within(screen.getByLabelText('Criterion Maps')).getByRole('button', { name: 'Add sub-criterion' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete Maps' }));
    await userEvent.click(screen.getByLabelText('Qualify on gates only'));
    expect(screen.queryByLabelText(/Minimum qualifying score/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add band' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete band Cold' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(api.to(`PUT ${MODEL}/draft`)).toHaveLength(1));
    const sent = (api.to(`PUT ${MODEL}/draft`)[0]?.body as { config: QualityConfig }).config;
    expect(sent.criteria.map((c) => c.name)).toEqual(['Reachable contact', 'Not already in the CRM']);
    expect(sent.minQualificationScore).toBeNull();
    expect(sent.bands.map((b) => b.label)).toEqual(['Hot', 'Warm', '']);
  });

  it('publishes after a confirmation and says how many leads are rescored', async () => {
    const api = mockApi({
      [`GET ${MODEL}`]: answer(true, true), [`GET ${MODEL}/changes`]: events, [`POST ${CRM}/quality/validate`]: validator,
      [`POST ${MODEL}/publish`]: { published: { ...draft, status: 'published' }, recalculationJobId: 'j1', total: 7, rescored: 7 },
    });
    renderPage(<QualitySettingsPage title="Lead quality score" />, { session: owner, definition });
    await waitFor(() => expect(screen.getByText('Ready to publish.')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    const dialog = screen.getByRole('dialog', { name: 'Publish version 2?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('Version 2 published. Rescoring 7 leads in the background.')).toBeInTheDocument();
    expect(api.to(`PUT ${MODEL}/draft`)).toHaveLength(0);
    expect(api.to(`POST ${MODEL}/publish`)[0]?.body).toEqual({ revision: 5 });
  });

  it('asks to reload when the draft changed meanwhile', async () => {
    mockApi({
      [`GET ${MODEL}`]: answer(true, true), [`GET ${MODEL}/changes`]: events, [`POST ${CRM}/quality/validate`]: validator,
      [`PUT ${MODEL}/draft`]: { status: 409, body: { error: 'Someone else saved this draft after you opened it. Reload to see their changes.' } },
    });
    renderPage(<QualitySettingsPage title="Lead quality score" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('The draft changed after you opened it. Reload to see the latest before saving or publishing.')).toBeInTheDocument();
    const notice = screen.getByText(/The draft changed after you opened it/).closest('[role="alert"]') as HTMLElement;
    await userEvent.click(within(notice).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(screen.queryByText(/The draft changed after you opened it/)).not.toBeInTheDocument());
  });

  it('shows the rules a refused save broke', async () => {
    mockApi({
      [`GET ${MODEL}`]: answer(true, true), [`GET ${MODEL}/changes`]: events, [`POST ${CRM}/quality/validate`]: { issues: [], total: 100, config },
      [`PUT ${MODEL}/draft`]: { status: 422, body: { error: 'The scoring model has problems.', issues: [{ path: 'bands', code: 'BAND_ZERO_MISSING', message: 'Add a band that starts at 0.', amount: null }, { path: 'criteria.0.key', code: 'KEY_INVALID', message: 'Keys use lowercase letters, digits and _.', amount: null }] } },
    });
    renderPage(<QualitySettingsPage title="Lead quality score" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('The scoring model has problems.')).toBeInTheDocument();
    expect(screen.getByText('Add a band that starts at 0.')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Key problems' })).getByText('Keys use lowercase letters, digits and _.')).toBeInTheDocument();
  });

  it('discards the draft and restores an older version', async () => {
    const api = mockApi({
      [`GET ${MODEL}`]: answer(true, true), [`GET ${MODEL}/changes`]: events, [`POST ${CRM}/quality/validate`]: validator,
      [`DELETE ${MODEL}/draft`]: { discarded: 1 }, [`POST ${MODEL}/versions/1/draft`]: { draft, from: 1 },
    });
    renderPage(<QualitySettingsPage title="Lead quality score" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Restore version 1' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Restore version 1?' })).getByRole('button', { name: 'Restore' }));
    expect(await screen.findByText('Draft started from version 1.')).toBeInTheDocument();
    expect(api.to(`POST ${MODEL}/versions/1/draft`)).toHaveLength(1);
    await userEvent.click(await screen.findByRole('button', { name: 'Discard draft' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Discard this draft?' })).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(api.to(`DELETE ${MODEL}/draft`)).toHaveLength(1));
  });

  it('shows a failed load with a retry', async () => {
    mockApi({ [`GET ${MODEL}`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } }, [`GET ${MODEL}/changes`]: events });
    renderPage(<QualitySettingsPage title="Lead quality score" />, { session: owner, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
