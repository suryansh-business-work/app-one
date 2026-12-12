import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { agent, API, owner, settings } from './fixtures.ts';
import { bodyOf, draftOf, Settings } from './Settings.tsx';

describe('Support settings', () => {
  it('sends numbers and the categories in their order', () => {
    const body = bodyOf(draftOf(settings));
    expect(body).toMatchObject({ slaUrgentHours: 1, reopenDays: 3, utcOffsetMinutes: 330, problemMinLength: 10, learningMaxSeconds: 900, learningInsights: true });
    expect(body.problemCategories).toEqual([
      { key: 'BUG', label: 'Bug', active: true, sortOrder: 0 },
      { key: 'IDEA', label: 'Idea', active: true, sortOrder: 1 },
      { key: 'OLD', label: 'Old', active: false, sortOrder: 2 },
    ]);
  });

  it('is read-only for members', async () => {
    mockApi({ [`GET ${API}/settings`]: settings });
    renderPage(<Settings title="Settings" />, { session: agent });
    expect(await screen.findByText('Only owners and admins change these settings.')).toBeInTheDocument();
    expect(screen.getByLabelText('Urgent')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save settings' })).not.toBeInTheDocument();
  });

  it('checks the numbers, then saves with a new category', async () => {
    const api = mockApi({ [`GET ${API}/settings`]: { ...settings, canEdit: true }, [`PUT ${API}/settings`]: { ...settings, canEdit: true } });
    renderPage(<Settings title="Settings" />, { session: owner });
    const urgent = await screen.findByLabelText('Urgent');
    await userEvent.clear(urgent);
    await userEvent.type(urgent, '0');
    const shortest = screen.getByLabelText('Shortest video (seconds)');
    await userEvent.clear(shortest);
    await userEvent.type(shortest, '901');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Use more than 0 and at most 720 hours')).toBeInTheDocument();
    expect(screen.getByText('Use a whole number from 0 to 900')).toBeInTheDocument();
    expect(api.to(`PUT ${API}/settings`)).toHaveLength(0);
    await userEvent.clear(urgent);
    await userEvent.type(urgent, '2');
    await userEvent.clear(shortest);
    await userEvent.type(shortest, '5');
    await userEvent.click(screen.getByRole('button', { name: 'Add category' }));
    await userEvent.type(screen.getByLabelText('Category 4'), 'Payments');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    const body = api.to(`PUT ${API}/settings`)[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({ slaUrgentHours: 2, learningMinSeconds: 5 });
    expect((body.problemCategories as unknown[])[3]).toEqual({ label: 'Payments', active: true, sortOrder: 3 });
  });

  it('shows the server refusing a change', async () => {
    mockApi({
      [`GET ${API}/settings`]: { ...settings, canEdit: true },
      [`PUT ${API}/settings`]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { learningFormats: 'Allow at least one video format' } } },
    });
    renderPage(<Settings title="Settings" />, { session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Allow at least one video format')).toBeInTheDocument();
    expect(screen.getByText('Check the highlighted fields.')).toBeInTheDocument();
  });
});
