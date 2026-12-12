/**
 * Default deductions: GST registration and rate, and the percentages the business takes by default (its platform
 * fee, commissions from partners, suppliers and products, the channel's cut and what a cancellation keeps). The
 * profit calculator and new payouts start from these.
 */
import { SectionHeader } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { ReadOnlyNote, useManager } from './common.tsx';
import { deductionsSchema, gstSchema } from './schemas.ts';
import { SettingsForm, type SettingField } from './SettingsForm.tsx';

const GST: SettingField[] = [
  { key: 'gstRegistered', label: 'Registered for GST', kind: 'bool' },
  { key: 'gstin', label: 'GSTIN', kind: 'text', help: '15 characters, like 27AAAAA0000A1Z5.' },
  { key: 'gstPct', label: 'GST rate (%)', kind: 'number' },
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
      <SectionHeader title={title} description="GST and the percentages taken by default." />
      {!manager && <ReadOnlyNote />}
      <SettingsForm title="GST" fields={GST} schema={gstSchema} />
      <SettingsForm title="Deductions" fields={DEDUCTIONS} schema={deductionsSchema} />
    </Stack>
  );
}
