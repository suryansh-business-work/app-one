import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CRM, definition, owner, pick } from '../../fixtures.ts';
import type { Survey } from '../detail/tabsApi.ts';
import { INVALID, PublicSurvey, surveyToken } from './PublicSurvey.tsx';
import { blankQuestion, checkSurvey, SurveySettings } from './SurveySettings.tsx';

vi.setConfig({ testTimeout: 30_000 });

const survey: Survey = {
  id: 's1', title: 'Venue fit', description: 'A few questions', category: 'business', subCategory: 'Cafe', active: true, createdAt: null, updatedAt: null,
  questions: [
    { qid: 's', type: 'SECTION', label: 'Space', help: '', required: false, multi: false, options: [] },
    { qid: 'q1', type: 'MCQ', label: 'Seats', help: '', required: true, multi: false, options: ['10', '20'] },
  ],
  sections: [{ key: 's', title: 'Space', questions: [{ key: 'q1', label: 'Seats', kind: 'single', required: true, options: ['10', '20'], hint: null }] }],
};

describe('survey rules', () => {
  it('checks a survey and reads a token', () => {
    expect(checkSurvey({ title: '', description: '', category: '', subCategory: '', active: true, questions: [] })).toBe('Give the survey a title.');
    expect(checkSurvey({ title: 'X', description: '', category: '', subCategory: '', active: true, questions: [blankQuestion()] })).toBe('Question 1 needs a label.');
    expect(checkSurvey({ title: 'X', description: '', category: '', subCategory: '', active: true, questions: [{ ...blankQuestion('MCQ'), label: 'Pick', options: ['a'] }] })).toBe('Question 1: a choice needs at least two options.');
    expect(checkSurvey({ title: 'X', description: '', category: '', subCategory: '', active: true, questions: [{ ...blankQuestion('SECTION'), label: 'S' }] })).toBe('Add at least one question.');
    expect(checkSurvey({ title: 'X', description: '', category: '', subCategory: '', active: true, questions: [{ ...blankQuestion(), label: 'Name' }] })).toBeNull();
    expect(surveyToken('/s/abc_D-9')).toBe('abc_D-9');
    expect(surveyToken('/s/abc/')).toBe('abc');
    expect(surveyToken('/o/acme/leads')).toBeNull();
  });
});

describe('Lead surveys settings', () => {
  it('lists surveys, creates one with questions and deletes one', async () => {
    const api = mockApi({
      [`GET ${CRM}/surveys`]: { surveys: [survey] },
      [`POST ${CRM}/surveys`]: survey,
      [`DELETE ${CRM}/surveys/s1`]: { ok: true },
    });
    renderPage(<SurveySettings title="Lead surveys" />, { session: owner, definition });
    expect(await screen.findByRole('heading', { name: 'Venue fit' })).toBeInTheDocument();
    expect(screen.getByText('Business / Cafe · 1 questions in 1 step')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'New survey' }));
    const dialog = await screen.findByRole('dialog', { name: 'New survey' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Give the survey a title.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/Title/), 'Host fit');
    await pick('Lead type', 'Partner', dialog);
    await userEvent.type(within(dialog).getByLabelText('Question'), 'Your name');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Required' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add question' }));
    const second = within(dialog).getByRole('group', { name: 'Question 2' });
    await pick('Type', 'Choice', second);
    await userEvent.type(within(second).getByLabelText('Question'), 'Days');
    await userEvent.type(within(second).getByLabelText('Options (one per line)'), 'Sat{Enter}Sun');
    await userEvent.click(within(second).getByRole('checkbox', { name: 'Several answers' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`POST ${CRM}/surveys`)).toHaveLength(1));
    expect(api.to(`POST ${CRM}/surveys`)[0]!.body).toEqual({
      title: 'Host fit', description: '', category: 'partner', subCategory: '', active: true,
      questions: [
        { qid: '', type: 'TEXT', label: 'Your name', help: '', required: true, multi: false, options: [] },
        { qid: '', type: 'MCQ', label: 'Days', help: '', required: false, multi: true, options: ['Sat', 'Sun'] },
      ],
    });

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.to(`DELETE ${CRM}/surveys/s1`)).toHaveLength(1));
  });

  it('says when there are none', async () => {
    mockApi({ [`GET ${CRM}/surveys`]: { surveys: [] } });
    renderPage(<SurveySettings title="Lead surveys" />, { session: owner, definition });
    expect(await screen.findByText('No surveys yet. Create one to use it on leads.')).toBeInTheDocument();
  });
});

const T = '/api/t/tok';

describe('Public survey page', () => {
  it('shows the brand, checks required answers, submits and thanks', async () => {
    const api = mockApi({
      [`GET ${T}`]: { kind: 'lead-survey', org: { name: 'Acme', logo: null }, page: { title: 'Venue fit', description: 'A few questions', sections: survey.sections, submitted: false } },
      [`POST ${T}`]: { ok: true },
    });
    render(<PublicSurvey token="tok" />);
    expect(await screen.findByRole('heading', { name: 'Venue fit' })).toBeInTheDocument();
    expect(screen.getByText('Acme')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('Please answer Seats')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: '20' }));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('Thank you! Your answers were sent.')).toBeInTheDocument();
    expect(api.to(`POST ${T}`)[0]!.body).toEqual({ answers: { q1: '20' } });
  });

  it('says an answered link was already submitted, and an unknown one is invalid', async () => {
    mockApi({ [`GET ${T}`]: { status: 410, body: { error: 'This link has already been used.', status: 'used', org: { name: 'Acme', logo: null } } } });
    const { unmount } = render(<PublicSurvey token="tok" />);
    expect(await screen.findByText('This survey has already been submitted. Thank you!')).toBeInTheDocument();
    unmount();
    mockApi({ [`GET ${T}`]: { status: 404, body: { error: 'This link does not exist.' } } });
    render(<PublicSurvey token="tok" />);
    expect(await screen.findByText(INVALID)).toBeInTheDocument();
  });

  it('shows a failed submission', async () => {
    mockApi({
      [`GET ${T}`]: { kind: 'lead-survey', org: { name: 'Acme', logo: '/api/t/tok/logo' }, page: { title: 'Venue fit', description: '', sections: survey.sections, submitted: false } },
      [`POST ${T}`]: { status: 400, body: { error: 'Pick from the options for Seats' } },
    });
    render(<PublicSurvey token="tok" />);
    await userEvent.click(await screen.findByRole('radio', { name: '10' }));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('Pick from the options for Seats')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Acme' })).toHaveAttribute('src', '/api/t/tok/logo');
  });
});
