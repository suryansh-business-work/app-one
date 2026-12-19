import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { definition, meAnswer, member, ME } from './fixtures.ts';
import { MyRecord } from './MyRecord.tsx';
import type { Work } from './people.ts';

const work: Work = {
  position: 'Senior designer', team: 'Brand', grade: 'G3', shift: 'Early', shiftStarts: '08:00', shiftEnds: '16:00', workTime: 'part', workFrom: 'remote', workNote: 'Office on Tuesday',
  hoursPerDay: 6, workDays: ['mon', 'tue'], city: 'Leeds', region: 'Yorkshire', country: 'gb', bio: 'I draw', links: [{ label: 'Portfolio', url: 'https://a.example/asha' }], photo: 'v1',
};
const open = (mine: Work) => {
  const api = mockApi({ [`GET ${ME}`]: meAnswer({ work: mine }), [`PUT ${ME}/about`]: { work } });
  renderPage(<MyRecord title="My record" />, { definition, session: member });
  return api;
};
const form = () => within(screen.getByRole('dialog', { name: 'About me' }));
const edit = async () => userEvent.click(await screen.findByRole('button', { name: 'Edit about me' }));
const choosePhoto = (make: () => Promise<unknown>) => {
  vi.stubGlobal('createImageBitmap', make);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => undefined } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,AAAA');
  const input = form().getByLabelText('Photo');
  const asked = vi.spyOn(input, 'click');
  fireEvent.click(form().getByRole('button', { name: /photo$/ }));
  expect(asked).toHaveBeenCalled();
  fireEvent.change(input, { target: { files: [new File(['x'], 'me.png', { type: 'image/png' })] } });
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('About me', () => {
  it('shows how I work, and the company’s way where HR wrote nothing', async () => {
    open(work);
    for (const text of ['Senior designer', 'Early (08:00 to 16:00)', 'Part time', 'Remote · Office on Tuesday', 'Monday, Tuesday', 'Leeds, Yorkshire, United Kingdom', 'I draw']) {
      expect(await screen.findByText(text)).toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'Portfolio' })).toHaveAttribute('href', 'https://a.example/asha');
    expect(screen.queryByText('As the company')).not.toBeInTheDocument();
  });

  it('adds a photo, a bio and links, with what is wrong under its field', async () => {
    const api = open({ photo: null });
    expect(await screen.findAllByText('As the company')).toHaveLength(3);
    expect(screen.getByText(/^Add a photo and a few words/)).toBeInTheDocument();
    await edit();
    choosePhoto(() => Promise.reject(new Error('no picture')));
    expect(await form().findByText('This file is not a picture. Use a PNG, JPEG or WebP.')).toBeInTheDocument();
    choosePhoto(() => Promise.resolve({ width: 400, height: 300 }));
    expect(await form().findByRole('button', { name: 'Change photo' })).toBeInTheDocument();
    await userEvent.type(form().getByLabelText('A few words about you'), 'I paint');
    await userEvent.click(form().getByRole('button', { name: 'Add a link' }));
    await userEvent.type(form().getByLabelText(/^Address of the link/), 'a.example');
    await userEvent.click(form().getByRole('button', { name: 'Save' }));
    expect(await form().findByText('Name the link')).toBeInTheDocument();
    expect(form().getByText('Enter a full link starting with https://')).toBeInTheDocument();
    await userEvent.type(form().getByLabelText(/^Name of the link/), 'Site');
    fireEvent.change(form().getByLabelText(/^Address of the link/), { target: { value: 'https://a.example' } });
    await userEvent.click(form().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`PUT ${ME}/about`)[0]!.body).toEqual({ bio: 'I paint', links: [{ label: 'Site', url: 'https://a.example' }], photo: 'data:image/jpeg;base64,AAAA' });
    expect(api.to(`GET ${ME}`)).toHaveLength(2);
  });

  it('takes the photo away, or leaves it all as it is', async () => {
    const api = open(work);
    await edit();
    await userEvent.click(form().getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await edit();
    await userEvent.click(form().getByRole('button', { name: 'Take it away' }));
    expect(form().getByRole('button', { name: 'Add a photo' })).toBeInTheDocument();
    await userEvent.click(form().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`PUT ${ME}/about`)).toHaveLength(1));
    expect(api.to(`PUT ${ME}/about`)[0]!.body).toEqual({ bio: 'I draw', links: work.links, photo: '' });
  });
});
