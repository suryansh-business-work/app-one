/** The salary template: pay lines that work out their amounts from an annual CTC. Sums run in paise, as on the server. */
import type { CompLine } from '../api.ts';
import type { PayLineValues } from './schemas.ts';

/** `percent-of-*` takes the line's amount as a percentage; `balance` is what the other lines leave of the CTC. */
export type Calc = 'fixed' | 'percent-of-ctc' | 'percent-of-basic' | 'balance';
export type TemplateLine = CompLine & { calc?: Calc };

export const CALC: Record<Calc, string> = {
  fixed: 'Fixed amount',
  'percent-of-ctc': '% of CTC',
  'percent-of-basic': '% of basic',
  balance: 'Balance of CTC',
};

const calcOf = (line: TemplateLine): Calc => line.calc ?? 'fixed';

/** Does any line need an annual CTC to be worked out? */
export const needsCtc = (template: readonly TemplateLine[]): boolean => template.some((l) => calcOf(l) !== 'fixed');

const asLine = (l: TemplateLine, amount: string): PayLineValues => ({ label: l.label, kind: l.kind, amount, targetLinked: !!l.targetLinked });

/** Lines of a template or a pay revision as editable lines; what a CTC would work out stays empty. */
export const fromTemplate = (template: readonly TemplateLine[]): PayLineValues[] =>
  template.map((l) => asLine(l, calcOf(l) === 'fixed' && l.amount ? String(l.amount) : ''));

/**
 * The template's lines for an annual CTC in rupees. The first line is the basic. Deductions come out of the employee's
 * gross, so they are no part of the CTC. `over` says the lines come to more than the CTC, so nothing is left to balance.
 */
export function applySalaryTemplate(annualCtc: number, template: readonly TemplateLine[]): { lines: PayLineValues[]; over: boolean } {
  const month = Math.round((annualCtc * 100) / 12);
  const percent = (of: number, l: TemplateLine) => Math.round((of * l.amount) / 100);
  const amounts = template.map((l) => {
    if (calcOf(l) === 'percent-of-ctc') return percent(month, l);
    return calcOf(l) === 'fixed' ? Math.round(l.amount * 100) : 0;
  });
  const basic = amounts[0] ?? 0;
  template.forEach((l, i) => { if (calcOf(l) === 'percent-of-basic') amounts[i] = percent(basic, l); });
  const used = template.reduce((sum, l, i) => (l.kind === 'deduction' ? sum : sum + amounts[i]!), 0);
  template.forEach((l, i) => { if (calcOf(l) === 'balance') amounts[i] = Math.max(0, month - used); });
  return { lines: template.map((l, i) => asLine(l, String(amounts[i]! / 100))), over: used > month };
}
