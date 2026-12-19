import { formatDate } from '@dashapp/platform-ui';
import { fireEvent, screen } from '@testing-library/react';
import { click, jar, level, open, type } from '../test/fixtures.tsx';
import { ProductLabels } from './ProductLabels.tsx';

const codes = () => screen.queryAllByRole('img', { name: /^Barcode of/ }).map((c) => c.getAttribute('aria-label'));

test('as many labels as asked for, or one for every piece', () => {
  const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
  const close = vi.fn();
  open(<ProductLabels goods={[level({ expiresOn: '2027-01-05' }), { ...jar, barcode: 'é' }, level({ variant: 'v4', name: 'Out', barcode: '', sku: 'OUT-1', stock: -1 })]} onClose={close} />, '/o/acme/stock');
  expect(codes()).toEqual(['Barcode of 890', 'Barcode of OUT-1']);
  expect(screen.getByText(`Best before ${formatDate('2027-01-05')}`)).toBeInTheDocument();
  // A code a scanner cannot read stays as text.
  expect(screen.getByText('é')).toBeInTheDocument();
  type('Labels of each', '3');
  expect(codes()).toHaveLength(6);
  click('Print or save as PDF');
  expect(print).toHaveBeenCalledTimes(1);

  type('Labels of each', 'x');
  expect(screen.getByText('No labels.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Print or save as PDF' })).toBeDisabled();
  // Four shirts, no jar and none of what is sold out.
  type('Labels of each', '1');
  fireEvent.click(screen.getByLabelText('As many as there are in stock'));
  expect(codes()).toHaveLength(4);
  click('Close');
  expect(close).toHaveBeenCalled();
});

test('a whole warehouse is too much for one print', () => {
  open(<ProductLabels goods={[level({ stock: 501 })]} onClose={() => undefined} />, '/o/acme/stock');
  fireEvent.click(screen.getByLabelText('As many as there are in stock'));
  expect(screen.getByText('These are 501 labels. At most 500 print at once.')).toBeInTheDocument();
  expect(codes()).toEqual([]);
});
