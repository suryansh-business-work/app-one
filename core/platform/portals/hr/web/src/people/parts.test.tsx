/** The small pieces of the people pages: the emergency contact's line, the salary template and the person picker. */
import { Form, useSchemaForm, y } from '@dashapp/platform-ui';
import { checkForm, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, asha, ravi } from '../fixtures.ts';
import { contactLine, contactParts, hasNumber } from './contact.ts';
import { PayFields } from './PayLines.tsx';
import { PersonPicker } from './PersonPicker.tsx';
import { EMPTY_PERSONAL, emptyPay, MSG, paySchema, personalSchema } from './schemas.ts';
import { applySalaryTemplate, fromTemplate, needsCtc, type TemplateLine } from './template.ts';

describe('the emergency contact', () => {
  it('reads a line into its parts and writes it back', () => {
    const line = 'Anil Rao (father), +91 98765 43210';
    expect(contactParts(line)).toEqual({ contactName: 'Anil Rao', contactRelation: 'father', contactPhone: '+91 98765 43210' });
    expect(contactLine(contactParts(line))).toBe(line);
    expect(contactParts('Anil Rao, 98765 43210')).toEqual({ contactName: 'Anil Rao', contactRelation: '', contactPhone: '98765 43210' });
  });

  it('keeps any other text whole, in the name', () => {
    expect(contactParts(' Anil 9876543210 ')).toEqual({ contactName: 'Anil 9876543210', contactRelation: '', contactPhone: '' });
    expect(hasNumber('Anil 98765-43210')).toBe(true);
    expect(hasNumber('Anil')).toBe(false);
    expect(contactLine(contactParts(''))).toBe('');
  });

  it('needs a name and a number, or neither', () => {
    const errors = (more: object) => checkForm(personalSchema('2026-12-19'), { ...EMPTY_PERSONAL, name: 'Asha', ...more }).errors;
    expect(errors({})).toEqual({});
    expect(errors({ contactPhone: '9876543210' })).toEqual({ contactName: MSG.contactNameRequired });
    expect(errors({ contactName: 'Anil' })).toEqual({ contactPhone: MSG.contactPhoneRequired });
    expect(errors({ contactName: 'Anil 9876543210' })).toEqual({});
    expect(errors({ contactName: 'Anil', contactRelation: 'father)', contactPhone: '9876543210' })).toEqual({ contactRelation: MSG.contactNoBrackets });
  });
});

const template: TemplateLine[] = [
  { label: 'Basic', kind: 'earning', calc: 'percent-of-ctc', amount: 40 },
  { label: 'HRA', kind: 'earning', calc: 'percent-of-basic', amount: 50 },
  { label: 'Employer PF', kind: 'employer', amount: 1800 },
  { label: 'Tax', kind: 'deduction', amount: 200 },
  { label: 'Special', kind: 'earning', calc: 'balance', amount: 0, targetLinked: true },
];

describe('the salary template', () => {
  it('works every line out from the annual CTC, deductions aside', () => {
    const { lines, over } = applySalaryTemplate(1_200_000, template);
    expect(lines.map((l) => l.amount)).toEqual(['40000', '20000', '1800', '200', '38200']);
    expect(lines[4]).toEqual({ label: 'Special', kind: 'earning', amount: '38200', targetLinked: true });
    expect(over).toBe(false);
  });

  it('says when the lines come to more than the CTC, and takes an empty template', () => {
    const fixed: TemplateLine[] = [{ label: 'Basic', kind: 'earning', amount: 50000 }, { label: 'Rest', kind: 'earning', calc: 'balance', amount: 0 }];
    expect(applySalaryTemplate(120_000, fixed)).toMatchObject({ over: true, lines: [{ amount: '50000' }, { amount: '0' }] });
    expect(applySalaryTemplate(120_000, [])).toEqual({ lines: [], over: false });
  });

  it('leaves what a CTC would work out empty', () => {
    expect(needsCtc(template)).toBe(true);
    expect(needsCtc([template[2]!])).toBe(false);
    expect(fromTemplate(template).map((l) => l.amount)).toEqual(['', '', '1800', '200', '']);
  });

  it('fills the pay lines in from the CTC someone types', async () => {
    function Pay() {
      const form = useSchemaForm(paySchema(), { defaultValues: { ...emptyPay('2026-12-01'), lines: [] } });
      return <Form form={form}><PayFields template={[{ label: 'Basic', kind: 'earning', amount: 50000 }, template[4]!]} /></Form>;
    }
    renderPage(<Pay />, admin);
    const apply = () => userEvent.click(screen.getByRole('button', { name: 'Apply salary template' }));
    await apply();
    expect(screen.getByText('Enter what they cost a year, above zero.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Annual CTC'), '1200000');
    await apply();
    expect(screen.getAllByLabelText('Monthly amount').map((i) => (i as HTMLInputElement).value)).toEqual(['50000', '50000']);
    expect(screen.queryByText('Enter what they cost a year, above zero.')).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Annual CTC'));
    await userEvent.type(screen.getByLabelText('Annual CTC'), '120000');
    await apply();
    expect(screen.getByText('The template’s lines come to more than this CTC. Check them.')).toBeInTheDocument();
  });
});

describe('PersonPicker', () => {
  it('finds someone by part of their code or title, and goes back to nobody', async () => {
    const plain = record({ name: 'Nia Roy' }, { id: 'e3' });
    function Pick() {
      const form = useSchemaForm(y.object({ boss: y.string().required('Choose someone') }), { defaultValues: { boss: '' } });
      return <Form form={form}><PersonPicker name="boss" label="Reports to" people={[asha, ravi, plain]} empty="Nobody" /><p data-testid="picked">{form.watch('boss')}</p></Form>;
    }
    renderPage(<Pick />, admin);
    const box = screen.getByRole('combobox', { name: 'Reports to' });
    await userEvent.type(box, 'sales');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Ravi KumarEMP-0002 · Sales lead']);
    await userEvent.clear(box);
    await userEvent.type(box, 'nobody here');
    expect(screen.getByText('Nobody matches')).toBeInTheDocument();
    await userEvent.clear(box);
    await userEvent.type(box, 'nia');
    await userEvent.click(screen.getByRole('option', { name: 'Nia Roy' }));
    expect(screen.getByTestId('picked')).toHaveTextContent('e3');
    await userEvent.click(box);
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByTestId('picked')).toHaveTextContent(/^$/);
    await userEvent.tab();
    expect(await screen.findByText('Choose someone')).toBeInTheDocument();
  });
});
