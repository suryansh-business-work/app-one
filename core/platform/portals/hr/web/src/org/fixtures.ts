/** Test data of the org chart: a team with a head and the seat under them. */
import { record } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Rec } from '../api.ts';
import { API, HR, M, asha, page, ravi } from '../fixtures.ts';

export const SLOW = 30_000;
export const TEAMS = M('team-structures');
export const SEATS = M('team-seats');
export const REMOVE = (id: string) => `${HR}/org/seats/${id}/remove`;

export const team = record({ name: 'Sales team', description: 'Who sells', active: true }, { id: 't1', version: 2 });
export const head = record({ title: 'Head of sales', structure: 't1', kind: 'head', person: 'e1', status: 'filled', monthlyCost: 200000, sortOrder: 1 }, { id: 's1', version: 3 });
export const rep = record({ title: 'Account executive', structure: 't1', parent: 's1', kind: 'role', status: 'vacant', monthlyCost: 60000 }, { id: 's2', version: 2 });

/** The seat as the server answers after a write. */
export const after = (seat: Rec, values: Record<string, unknown>): Rec => ({ ...seat, version: seat.version + 1, values: { ...seat.values, ...values } });

export const routes = (seats: Rec[] = [head, rep], teams: Rec[] = [team]) => ({
  [`GET ${TEAMS}`]: page(teams),
  [`GET ${SEATS}`]: page(seats),
  [`GET ${M('employees')}`]: page([asha, ravi, record({ name: 'Old Hand', status: 'exited' }, { id: 'e8' })]),
});
export const SEAT = (id: string) => `${API}/m/team-seats/${id}`;

// ---- What tests do on the page ----

export const item = (name: string) => screen.getByRole('button', { name });
export const panel = () => screen.getByRole('region', { name: 'Seat' });
export const dialog = () => screen.getByRole('dialog');
export const valueOf = (term: string) => within(panel()).getByText(term, { selector: 'dt' }).nextElementSibling?.textContent;
export const press = async (inside: HTMLElement, name: string | RegExp) => userEvent.click(within(inside).getByRole('button', { name }));
export const pick = async (field: HTMLElement, option: string | RegExp) => {
  await userEvent.click(field);
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
export const type = async (field: HTMLElement, value: string) => {
  await userEvent.clear(field);
  await userEvent.type(field, value);
};
/** Only the digits: amounts follow the viewer's locale. */
export const digits = (node: Node | null | undefined) => node?.textContent?.replace(/[^\d]/g, '');
