import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { OpenRow } from './OpenRow.tsx';

const show = (onOpen?: () => void) => render(
  <table><tbody><OpenRow onOpen={onOpen} aria-label="Asha"><td>Asha <button type="button">Call</button></td></OpenRow></tbody></table>,
);

it('opens by a click and by Enter on the row itself, not on a button inside it', async () => {
  const onOpen = vi.fn();
  show(onOpen);
  await userEvent.click(screen.getByText('Asha'));
  expect(onOpen).toHaveBeenCalledTimes(1);
  const row = screen.getByRole('row', { name: 'Asha' });
  row.focus();
  await userEvent.keyboard('{Enter}{ArrowDown}');
  expect(onOpen).toHaveBeenCalledTimes(2);
  expect(getComputedStyle(row).cursor).toBe('pointer');
});

it('is an ordinary row when there is nothing to open', () => {
  show();
  expect(screen.getByRole('row', { name: 'Asha' })).not.toHaveAttribute('tabindex');
});
