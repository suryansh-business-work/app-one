import { mockApi } from '@dashapp/platform-ui/testing';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { clipboard } from './fixtures.ts';
import { promptToken, PublicPrompt } from './PublicPrompt.tsx';

const shared = {
  org: { name: 'Acme Corp', logo: 'https://acme.com/logo.png' },
  page: { title: 'Cold email', description: 'First mail to a lead.', category: 'sales', model: 'gpt-4o-mini', variables: ['name'], tokens: 5, prompt: 'Write to {{name}}' },
};

describe('a prompt shared by a public link', () => {
  it('reads the token from the address', () => {
    expect(promptToken('/s/abc-1_2')).toBe('abc-1_2');
    expect(promptToken('/s/abc/')).toBe('abc');
    expect(promptToken('/o/acme')).toBeNull();
  });

  it('shows the prompt and counts a copy', async () => {
    const api = mockApi({ 'GET /api/t/abc': shared, 'POST /api/t/abc': {} });
    render(<PublicPrompt token="abc" />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Cold email' })).toBeInTheDocument();
    expect(screen.getByText('A prompt shared by Acme Corp')).toBeInTheDocument();
    expect(screen.getByText('Fill in name')).toBeInTheDocument();
    clipboard();
    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText('Prompt copied.')).toBeInTheDocument();
    await waitFor(() => expect(api.to('POST /api/t/abc')[0]?.body).toEqual({ target: '' }));
  });

  it('shows a bare prompt, and copies it even when the use cannot be counted', async () => {
    const api = mockApi({ 'GET /api/t/abc': { org: { name: 'Acme Corp', logo: null }, page: { ...shared.page, description: '', model: '', variables: [] } }, 'POST /api/t/abc': { status: 500 } });
    render(<PublicPrompt token="abc" />);
    await screen.findByRole('heading', { name: 'Cold email' });
    expect(screen.queryByText(/Best with/)).not.toBeInTheDocument();
    clipboard();
    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(api.to('POST /api/t/abc')).toHaveLength(1));
  });

  it('says when the link no longer works', async () => {
    mockApi({ 'GET /api/t/gone': { status: 404, body: { error: 'This link does not work any more.' } } });
    render(<PublicPrompt token="gone" />);
    expect(await screen.findByText('This link does not work any more.')).toBeInTheDocument();
  });

  it('ignores an answer that comes after the page is gone', async () => {
    const api = mockApi({ 'GET /api/t/abc': shared, 'GET /api/t/gone': { status: 404, body: { error: 'Gone' } } });
    render(<PublicPrompt token="abc" />).unmount();
    render(<PublicPrompt token="gone" />).unmount();
    await waitFor(() => expect(api.calls).toHaveLength(2));
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.queryByText('Gone')).not.toBeInTheDocument();
  });
});
