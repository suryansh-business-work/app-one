import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { placeOf } from './about.tsx';
import { definition, member, ME } from './fixtures.ts';
import { found, People } from './People.tsx';
import type { Colleague, Directory } from './people.ts';

const person = (name: string | null, email: string, over: Partial<Colleague> = {}): Colleague => ({ name, email, jobTitle: null, department: null, location: null, manager: null, photo: null, ...over });
const asha = person('Asha Rao', 'asha@acme.com', {
  jobTitle: 'Designer', department: 'Product', team: 'Brand', manager: 'Meera Iyer', bio: 'I draw', links: [{ label: 'Portfolio', url: 'https://a.example/asha' }], workFrom: 'hybrid', city: 'Leeds', country: 'gb', photo: '2026-12-01T10:00:00Z',
});
const ravi = person('Ravi Kumar', 'ravi@acme.com', { department: 'Sales' });
const all: Directory = { departments: ['Product', 'Sales'], teams: ['Brand'], items: [asha, person(null, 'new@acme.com'), ravi] };
const open = (answer: unknown = all, path = '/o/acme/people') => {
  const api = mockApi({ [`GET ${ME}/directory`]: answer });
  renderPage(<People title="People" />, { definition, session: member, path });
  return api;
};
const list = async () => within(await screen.findByRole('list', { name: 'People' }));

describe('People', () => {
  it('finds colleagues and shows what one of them tells', async () => {
    open();
    expect((await list()).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('3 people')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Search people'), 'leeds draw');
    expect(await screen.findByText('Nobody matches this search.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search people'));
    await userEvent.type(screen.getByLabelText('Search people'), 'brand asha');
    expect(await screen.findByText('1 person')).toBeInTheDocument();
    await userEvent.click((await list()).getByRole('button', { name: /Asha Rao/ }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Asha Rao' }));
    for (const text of ['I draw', 'Meera Iyer', 'Office and remote', 'Leeds, United Kingdom']) expect(drawer.getByText(text)).toBeInTheDocument();
    expect(drawer.getByRole('link', { name: 'asha@acme.com' })).toHaveAttribute('href', 'mailto:asha@acme.com');
    expect(drawer.getByRole('link', { name: 'Portfolio' })).toHaveAttribute('href', 'https://a.example/asha');
    await userEvent.click(drawer.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('filters by department and team, kept in the address', async () => {
    open(all, '/o/acme/people?department=Sales&person=new@acme.com');
    expect(await screen.findByRole('dialog', { name: 'new@acme.com' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await list()).getByText('Ravi Kumar')).toBeInTheDocument();
    expect((await list()).queryByText('Asha Rao')).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Department'));
    await userEvent.click(await screen.findByRole('option', { name: 'All' }));
    await userEvent.click(screen.getByLabelText('Team'));
    await userEvent.click(await screen.findByRole('option', { name: 'Brand' }));
    expect(await screen.findByText('1 person')).toBeInTheDocument();
    expect(found(all.items, '', 'Sales', 'Brand')).toEqual([]);
    expect(placeOf({ city: 'Panaji', country: 'Home base' })).toBe('Panaji, Home base');
  });

  it('turns pages, and starts again when fewer match', async () => {
    const many = Array.from({ length: 30 }, (_, i) => person(`Person ${String(i + 1).padStart(2, '0')}`, `p${i + 1}@acme.com`));
    open({ departments: [], teams: [], items: many });
    expect((await list()).getAllByRole('listitem')).toHaveLength(24);
    expect(screen.queryByLabelText('Team')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /next page/i }));
    expect((await list()).getByText('Person 30')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Search people'), '05');
    expect((await list()).getByText('Person 05')).toBeInTheDocument();
  });
});
