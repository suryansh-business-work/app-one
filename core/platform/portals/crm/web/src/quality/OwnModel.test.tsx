import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { config, CRM, definition, member, owner, pick } from '../fixtures.ts';
import type { QualityModel, QualitySettingsAnswer } from './api.ts';
import { QualitySettingsPage } from './QualitySettingsPage.tsx';

vi.setConfig({ testTimeout: 30_000 });

const SHARED = `${CRM}/quality/model`;
const CREATOR = `${CRM}/quality/creator`;
const published: QualityModel = {
  id: 'q1', leadType: 'leads', version: 3, status: 'published', changeNote: 'Shared rules', revision: 1, config,
  createdBy: null, updatedBy: null, publishedBy: 'owner@acme.com', publishedAt: '2026-12-01T10:00:00Z', updatedAt: null, weightageTotal: 100,
};
const creator: QualityModel = { ...published, id: 'c1', leadType: 'own:creator', version: 1, changeNote: 'Creators' };
const draft: QualityModel = { ...creator, id: 'c2', status: 'draft', publishedAt: null };
const types = (own: string[]) => [{ value: 'business', label: 'Business' }, { value: 'creator', label: 'Creator' }, { value: 'partner', label: 'Partner' }].map((t) => ({ ...t, own: own.includes(t.value) }));
const answer = (over: Partial<QualitySettingsAnswer> = {}): QualitySettingsAnswer => ({
  leadType: null, own: true, leadTypes: types([]), published, draft: null, versions: [published], autoChecks: ['none'], thresholdChecks: [],
  limits: { criteria: 30, subCriteria: 12, bands: 8, name: 80, guidance: 300, note: 300 }, canManage: true, ...over,
});
const sharing = answer({ leadType: 'creator', own: false, versions: [] });
const own = answer({ leadType: 'creator', leadTypes: types(['creator']), published: creator, versions: [creator] });
const none = { events: [] };
const valid = { issues: [], total: 100, config };
const page = (path = '/', session = owner) => renderPage(<QualitySettingsPage title="Lead quality score" />, { session, definition, path });

describe('A scoring model of a lead type\'s own', () => {
  it('starts from the shared model and scores its leads once it is published', async () => {
    const api = mockApi({
      [`GET ${SHARED}`]: answer(), [`GET ${SHARED}/changes`]: none, [`GET ${CREATOR}`]: sharing, [`GET ${CREATOR}/changes`]: none,
      [`POST ${CREATOR}/versions/3/draft`]: { draft, from: 3 }, [`POST ${CRM}/quality/validate`]: valid,
      [`POST ${CREATOR}/publish`]: { published: creator, recalculationJobId: 'j', total: 1, rescored: 1 },
    });
    page();
    expect(await screen.findByText('Published v3')).toBeInTheDocument();
    await pick('Scoring model for', 'Creator');
    expect(await screen.findByText('Creator uses the shared model.')).toBeInTheDocument();
    expect(screen.getByText('Shared v3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use the shared model' })).not.toBeInTheDocument();
    api.set(`GET ${CREATOR}`, { ...sharing, draft, versions: [draft] });
    await userEvent.click(screen.getByRole('button', { name: 'Give it its own model' }));
    expect(await screen.findByText('Creator uses the shared model until its own one is published.')).toBeInTheDocument();
    expect(api.to(`POST ${CREATOR}/versions/3/draft`)[0]!.query.get('shared')).toBe('true');
    api.set(`GET ${CREATOR}`, own);
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    const dialog = screen.getByRole('dialog', { name: 'Publish version 1?' });
    expect(within(dialog).getByText(/^Every Creator lead is scored again/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('button', { name: 'Use the shared model' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Scoring model for' })).toHaveTextContent('Creator · own model');
    expect(api.to(`POST ${SHARED}/publish`)).toHaveLength(0);
  });

  it('goes back to the shared model after a confirmation', async () => {
    const api = mockApi({ [`GET ${CREATOR}`]: own, [`GET ${CREATOR}/changes`]: none, [`POST ${CREATOR}/share`]: { recalculationJobId: 'j', total: 4 } });
    page('/?type=creator');
    const button = await screen.findByRole('button', { name: 'Use the shared model' });
    await userEvent.click(button);
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(api.to(`POST ${CREATOR}/share`)).toHaveLength(0);
    api.set(`GET ${CREATOR}`, sharing);
    await userEvent.click(button);
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Use the shared scoring model for Creator?' })).getByRole('button', { name: 'Use the shared model' }));
    expect(await screen.findByText('Creator uses the shared scoring model again. Rescoring 4 leads in the background.')).toBeInTheDocument();
    expect(await screen.findByText('Creator uses the shared model.')).toBeInTheDocument();
  });

  it('says why it could not go back', async () => {
    mockApi({ [`GET ${CREATOR}`]: own, [`GET ${CREATOR}/changes`]: none, [`POST ${CREATOR}/share`]: { status: 422, body: { error: 'This lead type already uses the shared model.' } } });
    page('/?type=creator');
    await userEvent.click(await screen.findByRole('button', { name: 'Use the shared model' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Use the shared model' }));
    expect(await screen.findByText('This lead type already uses the shared model.')).toBeInTheDocument();
  });

  it('names the types the shared model does not score, also when it is published', async () => {
    const api = mockApi({
      [`GET ${SHARED}`]: answer({ leadTypes: types(['creator', 'partner']), draft: { ...published, id: 'q2', version: 4, status: 'draft' } }), [`GET ${SHARED}/changes`]: none,
      [`GET ${CREATOR}`]: own, [`GET ${CREATOR}/changes`]: none, [`POST ${CRM}/quality/validate`]: valid,
    });
    page();
    expect(await screen.findByText('Creator, Partner: own model, not changed here.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    const dialog = screen.getByRole('dialog', { name: 'Publish version 4?' });
    expect(within(dialog).getByText(/^Every lead that uses the shared model is scored again/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await pick('Scoring model for', 'Creator · own model');
    expect(await screen.findByText('Published v1')).toBeInTheDocument();
    await pick('Scoring model for', 'Every lead type (shared)');
    await waitFor(() => expect(api.to(`GET ${SHARED}`)).toHaveLength(2));
  });

  it('is read only for members', async () => {
    mockApi({ [`GET ${CREATOR}`]: { ...sharing, canManage: false }, [`GET ${CREATOR}/changes`]: none });
    page('/?type=creator', member);
    expect(await screen.findByText('Creator uses the shared model.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Give it its own model' })).not.toBeInTheDocument();
  });
});
