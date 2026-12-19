import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { admin, HR } from '../fixtures.ts';
import { Reporting } from './Reporting.tsx';

const person = (id: string, name: string, manager: string | null = null, more = {}) => ({ id, name, jobTitle: 'Engineer', department: null, status: 'active', manager, team: null, ...more });
const people = [person('a', 'Asha Rao'), person('b', 'Ravi Kumar', 'a', { team: 'Core' }), person('c', 'Meera Shah', 'b'), person('d', 'Ines Gomez', 'a'), person('e', 'Sam Solo')];
const Where = () => <output>{useLocation().pathname + useLocation().search}</output>;
const open = (list = people) => {
  mockApi({ [`GET ${HR}/reporting`]: { people: list } });
  renderPage(<><Reporting org="acme" /><Where /></>, admin);
};
const card = (name: string) => screen.queryByRole('button', { name });

describe('Reporting lines', () => {
  it('folds and opens the people under someone', async () => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: '1 report of Ravi Kumar' }));
    expect(card('Meera Shah')).not.toBeInTheDocument();
    expect(card('Ines Gomez')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '1 report of Ravi Kumar' }));
    expect(card('Meera Shah')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Fold all' }));
    expect(card('Ravi Kumar')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2 reports of Asha Rao' })).toHaveAttribute('aria-expanded', 'false');
    await userEvent.type(screen.getByLabelText('Find someone'), 'meera');
    // The way to the person who was found is open, the rest stays folded.
    expect(card('Meera Shah')).toHaveAttribute('aria-pressed', 'true');
    expect(card('Ines Gomez')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Find someone'), 'x');
    expect(screen.getByText('Nobody in the chart has this name.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open all' }));
    expect(card('Ines Gomez')).toBeInTheDocument();
  });

  it('zooms between two limits', async () => {
    open();
    const larger = await screen.findByRole('button', { name: 'Larger' });
    await userEvent.click(larger);
    await userEvent.click(larger);
    expect(screen.getByText('150%')).toBeInTheDocument();
    expect(larger).toBeDisabled();
    for (let i = 0; i < 5; i += 1) await userEvent.click(screen.getByRole('button', { name: 'Smaller' }));
    expect(screen.getByRole('button', { name: 'Smaller' })).toBeDisabled();
  });

  it('opens a record, and lists who stands outside', async () => {
    open();
    const outside = within(await screen.findByRole('region', { name: 'Outside the chart' }));
    expect(outside.getByRole('link', { name: 'Sam Solo' })).toHaveAttribute('href', '/o/acme/people?employee=e');
    await userEvent.click(card('Ravi Kumar')!);
    expect(screen.getByText('/o/acme/people?employee=b')).toBeInTheDocument();
  });

  it('says so when nobody reports to anyone', async () => {
    open([]);
    expect(await screen.findByText(/Nobody reports to anyone yet/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Outside the chart' })).not.toBeInTheDocument();
  });
});
