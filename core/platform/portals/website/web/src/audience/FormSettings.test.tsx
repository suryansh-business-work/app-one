import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, member } from '../fixtures.ts';
import { FormSettings } from './FormSettings.tsx';

vi.setConfig({ testTimeout: 30_000 });

const settings = {
  alertEmails: ['team@acme.com'], autoReply: false, replySubject: 'We have your message', replyText: 'Thanks', welcome: true, welcomeSubject: 'Welcome', welcomeText: 'Hi {name}',
  allowFiles: true, askQuestion: false,
};
const GET = `GET ${API}/forms/settings`;
const PUT = `PUT ${API}/forms/settings`;
const open = () => renderPage(<FormSettings title="Form settings" />, member);
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Form settings', () => {
  it('turns the answer on, writes it and saves everything', async () => {
    const api = mockApi({ [GET]: { settings, version: 4 }, [PUT]: { settings, version: 5 } });
    open();
    expect(await screen.findByLabelText('Tell these people by email')).toHaveValue('team@acme.com');
    expect(screen.queryByLabelText('Text of the answer')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: 'Answer every visitor by email' }));
    type('Text of the answer', ' Dear {name} ');
    type('Subject of the answer', '');
    type('Subject of the welcome', 'Hello');
    type('Text of the welcome', 'Glad you are here');
    type('Tell these people by email', 'Team@acme.com; asha@acme.com team@acme.com');
    await userEvent.click(screen.getByRole('switch', { name: 'Visitors can attach files' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Ask a small sum before a form is sent' }));
    await save();
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(api.to(PUT)[0]!.body).toEqual({
      values: {
        alertEmails: ['team@acme.com', 'asha@acme.com'], autoReply: true, replySubject: null, replyText: 'Dear {name}', welcome: true, welcomeSubject: 'Hello',
        welcomeText: 'Glad you are here', allowFiles: false, askQuestion: true,
      },
      version: 4,
    });
    await vi.waitFor(() => expect(api.to(GET)).toHaveLength(2));
    await userEvent.click(screen.getByRole('switch', { name: 'Welcome new subscribers by email' }));
    expect(screen.queryByLabelText('Text of the welcome')).not.toBeInTheDocument();
  });

  it('checks the emails before sending', async () => {
    const api = mockApi({ [GET]: { settings, version: null } });
    open();
    await screen.findByLabelText('Tell these people by email');
    type('Tell these people by email', 'team');
    await save();
    expect(screen.getByText('List emails like hello@example.com, separated by commas')).toBeInTheDocument();
    type('Tell these people by email', Array.from({ length: 11 }, (_, n) => `a${n}@x.co`).join(' '));
    await save();
    expect(screen.getByText('At most 10 emails')).toBeInTheDocument();
    expect(api.to(PUT)).toHaveLength(0);
  });

  it('shows what the server refused, a change by someone else and a lost connection', async () => {
    const answers = [
      { status: 422, body: { error: 'Check the form', fields: { alertEmails: 'This is not an email.' } } },
      { status: 409, body: { error: 'Conflict' } },
      () => { throw new TypeError('Network is down'); },
    ];
    mockApi({ [GET]: { settings, version: 1 }, [PUT]: () => { const next = answers.shift()!; return typeof next === 'function' ? next() : next; } });
    open();
    await screen.findByLabelText('Tell these people by email');
    await save();
    expect(await screen.findByText('This is not an email.')).toBeInTheDocument();
    await save();
    expect(await screen.findByText('Someone else changed the settings. Reload to see their changes.')).toBeInTheDocument();
    await save();
    expect(await screen.findByText('Network is down')).toBeInTheDocument();
  });
});
