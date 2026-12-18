import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { expect, it } from 'vitest';
import { useParam } from './hooks.ts';

function Page() {
  const [ticket, setTicket] = useParam('ticket');
  return (
    <>
      <output>{`${ticket} ${useLocation().search}`}</output>
      <button type="button" onClick={() => setTicket('t2')}>Open</button>
      <button type="button" onClick={() => setTicket(null)}>Close</button>
    </>
  );
}

it('keeps what is open in the address, next to its other parts', async () => {
  render(<MemoryRouter initialEntries={['/a?tab=all']}><Page /></MemoryRouter>);
  const shown = () => screen.getByRole('status').textContent;
  expect(shown()).toBe('null ?tab=all');
  await userEvent.click(screen.getByRole('button', { name: 'Open' }));
  expect(shown()).toBe('t2 ?tab=all&ticket=t2');
  await userEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(shown()).toBe('null ?tab=all');
});
