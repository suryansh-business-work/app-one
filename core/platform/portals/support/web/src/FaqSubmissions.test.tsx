import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FaqSubmissions } from './FaqSubmissions.tsx';
import { agent, API, M, page } from './fixtures.ts';

const asked = record({ question: 'How do refunds work?', email: 'asha@example.com', page: 'pricing', status: 'new' }, { id: 'q1' });
const render = () => renderPage(<FaqSubmissions title="FAQ submissions" />, { session: agent });

describe('FAQ submissions', () => {
  it('lists new questions', async () => {
    const api = mockApi({ [`GET ${M('faq-submissions')}`]: page([asked]) });
    render();
    expect(await screen.findByText('How do refunds work?')).toBeInTheDocument();
    expect(screen.getByText('pricing')).toBeInTheDocument();
    expect(api.calls[0]?.query.get('f.status')).toBe('new');
  });

  it('says when there is nothing to answer', async () => {
    mockApi({ [`GET ${M('faq-submissions')}`]: page([]) });
    render();
    expect(await screen.findByText('No questions here.')).toBeInTheDocument();
  });

  it('answers a question as an FAQ', async () => {
    const api = mockApi({
      [`GET ${M('faq-submissions')}`]: page([asked]),
      [`POST ${API}/faq-submissions/q1/convert`]: { submission: asked, faq: record({}, { id: 'f1' }) },
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Answer as FAQ' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Question')).toHaveValue('How do refunds work?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish FAQ' }));
    expect(await within(dialog).findByText('Answer is required')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Answer'), 'Within 5 working days.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish FAQ' }));
    await screen.findByRole('button', { name: 'Answer as FAQ' });
    expect(api.to(`POST ${API}/faq-submissions/q1/convert`)[0]?.body).toEqual({ question: 'How do refunds work?', answer: 'Within 5 working days.', category: 'general', active: true });
  });

  it('sets a question aside, and shows a refusal', async () => {
    const api = mockApi({
      [`GET ${M('faq-submissions')}`]: page([asked]),
      [`POST ${API}/faq-submissions/q1/ignore`]: { status: 409, body: { error: 'This question is already an FAQ.' } },
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Ignore' }));
    expect(await screen.findByText('This question is already an FAQ.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/faq-submissions/q1/ignore`)).toHaveLength(1);
  });
});
