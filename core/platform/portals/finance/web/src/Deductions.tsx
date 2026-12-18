/**
 * Default deductions: the tax registration (GST, VAT or another) and its rate, and the percentages the business takes by default (its platform
 * fee, commissions from partners, suppliers and products, the channel's cut and what a cancellation keeps). The
 * profit calculator and new payouts start from these.
 */
import { orgCurrency, SectionHeader } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { ReadOnlyNote, useManager } from './common.tsx';
import { deductionsSchema, taxSchema } from './schemas.ts';
import { SettingsForm, type SettingField } from './SettingsForm.tsx';

const TAX: SettingField[] = [
  { key: 'taxName', label: 'Tax name', kind: 'text', help: 'GST, VAT, Sales tax: what your invoices call it.' },
  { key: 'gstRegistered', label: 'Registered for this tax', kind: 'bool' },
  { key: 'gstin', label: 'Tax number', kind: 'text', help: 'New invoices carry it. Issued invoices keep the number they were issued with.' },
  { key: 'gstPct', label: 'Tax rate (%)', kind: 'number', help: 'The rate offered on invoices until tax rates are listed in Invoice settings.' },
];

const DEDUCTIONS: SettingField[] = [
  { key: 'platformFeePct', label: 'Platform fee (%)', kind: 'number', help: 'Up to 30%.' },
  { key: 'partnerCommissionPct', label: 'Partner commission (%)', kind: 'number' },
  { key: 'supplierCommissionPct', label: 'Supplier commission (%)', kind: 'number' },
  { key: 'productCommissionPct', label: 'Product commission (%)', kind: 'number', help: 'Up to 50%.' },
  { key: 'channelCutPct', label: 'Channel cut (%)', kind: 'number', help: 'Up to 10%.' },
  { key: 'cancellationDeductionPct', label: 'Kept on cancellation (%)', kind: 'number' },
];

export function Deductions({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Your tax registration and the percentages taken by default." />
      {!manager && <ReadOnlyNote />}
      <SettingsForm title="Tax registration" fields={TAX} schema={taxSchema(orgCurrency())} />
      <SettingsForm title="Deductions" fields={DEDUCTIONS} schema={deductionsSchema} />
    </Stack>
  );
}
