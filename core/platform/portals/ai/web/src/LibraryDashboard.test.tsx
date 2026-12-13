import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Library, PromptStat } from './api.ts';
import { admin, API, member } from './fixtures.ts';
import { LibraryDashboard } from './LibraryDashboard.tsx';

const prompt = (over: Partial<PromptStat>): PromptStat => ({
  id: 'p1', key: 'support.reply.system', kind: 'feature', role: 'system', title: 'Reply system prompt', category: 'support', model: 'gpt-4o-mini',
  status: 'approved', tokenCount: 120, edited: true, updatedAt: '2026-12-01T10:00:00Z', features: ['support.reply'], calls: 40, failedCalls: 1, totalTokens: 4000, costUsd: 1.5,
  ...over,
});
const library: Library = {
  rangeDays: 30, featurePrompts: 2, systemPrompts: 1, userPrompts: 1, libraryPrompts: 1, approvedLibraryPrompts: 0, editedFeaturePrompts: 1,
  featuresTotal: 3, featuresWithPrompt: 2,
  byCategory: [{ key: 'support', feature: 2, library: 0 }, { key: 'sales', feature: 0, library: 1 }],
  byModel: [{ key: 'gpt-4o-mini', feature: 2, library: 1 }],
  prompts: [prompt({}), prompt({ id: 'p3', kind: 'library', title: 'Cold email', category: 'sales', status: 'draft', edited: null, features: [], calls: 0, costUsd: 0 })],
};

describe('Prompt library dashboard', () => {
  it('is for owners and admins', () => {
    mockApi({});
    renderPage(<LibraryDashboard title="Dashboard" />, { session: member });
    expect(screen.getByText('Only owners and admins see the prompt library dashboard')).toBeInTheDocument();
  });

  it('summarises the library and the usage behind each prompt', async () => {
    mockApi({ [`GET ${API}/prompts/dashboard`]: library });
    renderPage(<LibraryDashboard title="Dashboard" />, { session: admin });
    expect(await screen.findByText('1 system, 1 user')).toBeInTheDocument();
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Prompts' });
    expect(within(table).getByText('Edited')).toBeInTheDocument();
    expect(within(table).getByText('support.reply')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Prompts by category' })).toHaveTextContent('Sales');
  });

  it('filters by kind and says when nothing matches', async () => {
    mockApi({ [`GET ${API}/prompts/dashboard`]: { ...library, prompts: [prompt({})] } });
    renderPage(<LibraryDashboard title="Dashboard" />, { session: admin });
    await screen.findByRole('table', { name: 'Prompts' });
    await userEvent.click(screen.getByRole('button', { name: 'Library' }));
    expect(screen.getByText('No prompts here yet.')).toBeInTheDocument();
  });

  it('shows unset and unknown values as they are, and says when nothing is in the library', async () => {
    mockApi({ [`GET ${API}/prompts/dashboard`]: {
      ...library,
      byCategory: [{ key: '', feature: 1, library: 0 }, { key: 'labs', feature: 1, library: 0 }],
      byModel: [],
      prompts: [prompt({ category: 'labs', status: 'retired' }), prompt({ id: 'p4', title: 'No status', status: '' })],
    } });
    renderPage(<LibraryDashboard title="Dashboard" />, { session: admin });
    const byCategory = await screen.findByRole('table', { name: 'Prompts by category' });
    expect(byCategory).toHaveTextContent('Not set');
    expect(byCategory).toHaveTextContent('labs');
    expect(screen.getByText('No prompts yet.')).toBeInTheDocument();
    const rows = within(screen.getByRole('table', { name: 'Prompts' })).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('labs');
    expect(within(rows[1]!).getByText('retired')).toBeInTheDocument();
    expect(within(rows[2]!).getAllByRole('cell')[2]).toHaveTextContent('—');
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${API}/prompts/dashboard`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    renderPage(<LibraryDashboard title="Dashboard" />, { session: admin });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
