import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { timeOf } from '../format.ts';
import { LOOK, PAIRING, expectAccessible, failure, open } from '../test/app.tsx';
import { media } from '../test/media.ts';

const PICTURE = 'data:image/png;base64,AAAA';
const ACME = {
  ...LOOK, link: 'acme', name: 'Acme', heading: 'Welcome to Acme', text: 'Sign in with your work account.', image: PICTURE, imageDark: `${PICTURE}BBBB`, imageAlt: 'Our office', imageRight: true,
  panelTitle: 'Since 1998', panelText: 'We make things.', brandColor: '#ffd400', logo: `${PICTURE}CCCC`, support: 'it@acme.example',
};
const out = { phase: 'signed-out' } as const;
const button = 'Sign in with your browser';

describe('signing in', () => {
  it('starts in the browser, with the standard look', async () => {
    const { press, sent, reply } = await open(out);
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('Your time, in your hands')).toBeInTheDocument();
    expect(screen.getByText('Need help? Ask the administrator who invited you.')).toBeInTheDocument();
    await expectAccessible();
    reply('signIn.start', failure('There is no connection.'));
    await press(button);
    expect(sent('signIn.start')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent('There is no connection.');
  });

  it('says why the person was signed out, and when the sign-in cannot be kept', async () => {
    await open({ ...out, signedOut: 'This computer was removed.', keyStore: false });
    expect(screen.getByText(/This computer was removed./)).toHaveTextContent('stays on this computer for 7 days');
    expect(screen.getByText(/has no key store/)).toBeInTheDocument();
  });

  it('wears the look of the organization', async () => {
    const { update, press, calls, reply } = await open({ ...out, look: ACME });
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome to Acme' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Our office' })).toHaveAttribute('src', PICTURE);
    expect(screen.getByRole('img', { name: 'Acme' })).toHaveAttribute('src', ACME.logo);
    expect(screen.getByText('Since 1998')).toBeInTheDocument();
    expect(screen.getByText('We make things.')).toBeInTheDocument();
    expect(screen.getByText('Sign-in by dashapp.cloud')).toBeInTheDocument();
    // Yellow: the app writes black on it, whatever the organization would like.
    expect(getComputedStyle(screen.getByRole('button', { name: button })).color).toBe('rgb(0, 0, 0)');
    await expectAccessible();
    reply('open', failure('no'));
    await press('it@acme.example');
    expect(calls.at(-1)).toEqual(['open', { what: 'support' }]);
    await update({ look: { ...ACME, image: null, imageDark: null, logo: null, heading: '', text: '', panelTitle: '', panelText: '', support: 'https://help.acme.example/it', imageRight: false } });
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to Acme' })).toBeInTheDocument();
    expect(screen.getAllByText('Acme')).toHaveLength(2);
    expect(screen.getByText(/help.acme.example/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /help/ })).not.toBeInTheDocument();
  });

  it('shows the picture for the dark theme, or the light one when there is no other', async () => {
    media.dark = true;
    const { update } = await open({ ...out, look: ACME });
    expect(screen.getByRole('img', { name: 'Our office' })).toHaveAttribute('src', ACME.imageDark);
    await update({ look: { ...ACME, imageDark: null } });
    expect(screen.getByRole('img', { name: 'Our office' })).toHaveAttribute('src', PICTURE);
    await update({ look: { ...ACME, image: null, imageDark: null } });
    expect(screen.queryByRole('img', { name: 'Our office' })).not.toBeInTheDocument();
    await update({ look: null });
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
  });

  it('takes the standard panel text when the standard page has its own title', async () => {
    await open({ ...out, look: { ...LOOK, panelTitle: 'Hello' } });
    expect(screen.getByText('Hello')).toBeInTheDocument();
    expect(screen.queryByText(/Keys and clicks are only counted/)).not.toBeInTheDocument();
  });

  it('checks the link of an organization, and leads back to the standard page', async () => {
    const { user, press, sent, reply, answer, update } = await open(out);
    const field = screen.getByRole('textbox', { name: "Your organization's link" });
    await user.type(field, 'a!');
    await user.tab();
    expect(await screen.findByText('Use 3 to 40 small letters, digits or dashes')).toBeInTheDocument();
    expect(field).toBeInvalid();
    await user.clear(field);
    await user.type(field, ' ACME ');
    expect(field).toBeValid();
    reply('look.find', failure('We could not find this link.', { link: 'We could not find this link.' }));
    await press('Show this organization');
    expect(field).toHaveAccessibleDescription('We could not find this link.');
    expect(field).toHaveFocus();
    expect(sent('look.find')).toEqual([{ link: 'acme' }]);
    answer('look.find', undefined);
    await press('Show this organization');
    await update({ look: ACME });
    expect(screen.getByRole('textbox', { name: "Your organization's link" })).toHaveValue('acme');
    reply('look.find', failure('There is no connection.'));
    await press('Use the standard page');
    expect(sent('look.find').at(-1)).toEqual({ link: '' });
    expect(screen.getByRole('alert')).toHaveTextContent('There is no connection.');
  });
});

describe('the code', () => {
  it('is shown in large letters while the browser is asked', async () => {
    const { update, press, calls, reply } = await open({ ...out, pairing: { ...PAIRING, status: 'starting' } });
    expect(screen.getByRole('status')).toHaveTextContent('Getting a code…');
    await update({ pairing: PAIRING });
    expect(screen.getByRole('heading', { level: 1, name: 'Allow this computer' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Your code: K 7 Q M - R 4 T D' })).toHaveTextContent('K7QM-R4TD');
    expect(screen.getByText(new RegExp('https://tracker.dashapp.cloud'))).toHaveTextContent(timeOf(PAIRING.expiresAt).replace(/\s/g, ' '));
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for your answer');
    await expectAccessible();
    reply('signIn.openAgain', failure('There is no browser.'));
    await press('Open the browser again');
    expect(screen.getByRole('alert')).toHaveTextContent('There is no browser.');
    await press('Cancel');
    expect(calls.at(-1)).toEqual(['signIn.cancel', undefined]);
  });

  it.each([
    ['denied', 'This computer was not allowed', 'Somebody answered “no”'], ['expired', 'The code is too old', 'A code works for ten minutes'], ['failed', 'The sign-in could not start', 'The server is busy.'],
  ] as const)('says what went wrong and starts again: %s', async (status, title, text) => {
    const { press, sent } = await open({ ...out, pairing: { ...PAIRING, status, message: 'The server is busy.' } });
    expect(screen.getByRole('alert')).toHaveTextContent(title);
    expect(screen.getByRole('alert')).toHaveTextContent(text);
    await press('Start again');
    expect(sent('signIn.start')).toHaveLength(1);
  });

  it('leads to the download page when this version is too old', async () => {
    const { press, calls } = await open({ ...out, pairing: { ...PAIRING, status: 'update-required' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Update the app before you sign in.');
    await press('Open the download page');
    expect(calls.at(-1)).toEqual(['open', { what: 'downloads' }]);
  });
});
