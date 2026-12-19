import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { API, appError, bug, definition, member, screenRow } from './fixtures.ts';
import { Screens } from './Screens.tsx';

const LIST = `GET ${API}/screens`;
const open = () => renderPage(<Screens title="Crashed screens" />, { definition, session: member });
const pick = async (label: string, option: string) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

describe('Crashed screens', () => {
  it('lists screens, filters them, and shows the errors of one', async () => {
    const api = mockApi({
      [LIST]: {
        apps: ['shop-web', ''], items: [
          screenRow({ kinds: 4, errors: [appError({ bug, status: 'ignored' }), appError({ fingerprint: 'f2', title: 'Cannot read price' })] }),
          screenRow({ page: '', total: 1, errors: [] }),
        ],
      },
    });
    open();
    expect(await screen.findByText('No page given')).toBeInTheDocument();
    await pick('App', 'shop-web');
    await pick('Period', '7 days');
    await userEvent.click(screen.getByRole('switch', { name: /Only screens that stopped/ }));
    await waitFor(() => expect(Object.fromEntries(api.to(LIST).at(-1)!.query)).toEqual({ app: 'shop-web', days: '7', crashed: 'false' }));
    await userEvent.click(await screen.findByText('/checkout'));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('Ignored')).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Tax is wrong' })).toBeInTheDocument();
    expect(within(drawer).getByText('No open bug.')).toBeInTheDocument();
    expect(within(drawer).getByText('2 more kinds of error. Logs has them all.')).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('says when nothing was sent, after an error', async () => {
    const api = mockApi({ [LIST]: { status: 500, body: { error: 'Try later.' } } });
    open();
    expect(await screen.findByText('Try later.')).toBeInTheDocument();
    api.set(LIST, { items: [], apps: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No app has sent an error yet/)).toBeInTheDocument();
  });
});
