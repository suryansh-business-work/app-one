/**
 * My record: the signed-in person's HR record. Job, pay account and dates change only through HR; the contact
 * details and the emergency contact are theirs to change (HR's record follows).
 */
import { Card, check, formatDate, KeyValues, SectionHeader, StatusChip, FormDialog, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { mePath, saveContact, str, num, type ContactInput, type Me } from './api.ts';
import { BalanceTable, Loading, NoRecord, Problem } from './common.tsx';
import { contactSchema } from './schemas.ts';

const EMPLOYMENT: Record<string, string> = {
  'full-time': 'Full-time', 'part-time': 'Part-time', contract: 'Contract', intern: 'Intern', consultant: 'Consultant',
};
const STATUS: Record<string, string> = { onboarding: 'Onboarding', active: 'Active', 'on-notice': 'On notice', exited: 'Exited' };
const day = (v: unknown) => (str(v) ? formatDate(str(v)) : null);

export function MyRecord({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const me = useApi<Me>(mePath(org.slug));
  const [editing, setEditing] = useState(false);

  if (me.loading && !me.data) return <Loading />;
  if (me.error && !me.data) return <Problem error={me.error} retry={me.reload} />;
  const profile = me.data?.profile;
  if (!profile) return <Stack spacing={2}><SectionHeader title={title} /><NoRecord /></Stack>;
  const v = profile.values;
  const exited = v.status === 'exited';
  const notice = num(v.noticePeriodDays);

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={str(v.name) || title}
        description={[str(v.jobTitle), str(v.department)].filter(Boolean).join(' · ') || undefined}
        actions={str(v.status) ? <StatusChip label={STATUS[str(v.status)] ?? str(v.status)} tone={exited ? 'neutral' : v.status === 'on-notice' ? 'warn' : 'good'} /> : undefined}
      />
      {exited && <Alert severity="info">Your employment has ended, so your record is read-only.</Alert>}
      <Card title="Job">
        <KeyValues
          columns={3}
          items={[
            ['Employee code', str(v.employeeCode)],
            ['Work email', str(v.email)],
            ['Job title', str(v.jobTitle)],
            ['Department', str(v.department)],
            ['Manager', str(v.managerEmail)],
            ['Location', str(v.location)],
            ['Employment', EMPLOYMENT[str(v.employmentType)] ?? str(v.employmentType)],
            ['Joined', day(v.joinDate)],
            ['Probation ends', day(v.probationEndDate)],
            ['Notice period', notice === null ? null : `${notice} days`],
            ['Last working day', day(v.exitDate)],
          ]}
        />
      </Card>
      <Card title="Contact" action={<Button size="small" onClick={() => setEditing(true)} disabled={exited}>Edit</Button>}>
        <KeyValues
          items={[
            ['Phone', str(v.phone)],
            ['Personal email', str(v.personalEmail)],
            ['Address', str(v.address)],
            ['Emergency contact', str(v.emergencyContact)],
          ]}
        />
      </Card>
      <Card title="Salary account">
        <KeyValues
          items={[
            ['Account holder', str(v.bankAccountName)],
            ['Account', str(v.bankAccountMasked)],
            ['IFSC', str(v.ifsc)],
            ['Bank', str(v.bankName)],
          ]}
        />
      </Card>
      <Card title={me.data?.balances ? `Leave balances ${formatDate(me.data.balances.from)} – ${formatDate(me.data.balances.to)}` : 'Leave balances'}>
        <BalanceTable balances={me.data?.balances?.balances ?? []} />
      </Card>
      {editing && (
        <ContactDialog
          initial={{ phone: str(v.phone), personalEmail: str(v.personalEmail), address: str(v.address), emergencyContact: str(v.emergencyContact) }}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            me.reload();
          }}
        />
      )}
    </Stack>
  );
}

export function ContactDialog({ initial, onClose, onSaved }: Readonly<{ initial: ContactInput; onClose: () => void; onSaved: () => void }>) {
  const { org } = usePortal();
  const [values, setValues] = useState<ContactInput>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof ContactInput) => (e: { target: { value: string } }) => setValues((old) => ({ ...old, [key]: e.target.value }));
  const field = (key: keyof ContactInput, label: string, extra: object = {}) => (
    <TextField label={label} value={values[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} fullWidth size="small" {...extra} />
  );

  return (
    <FormDialog
      title="Edit contact details"
      description="HR's record changes with yours."
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(contactSchema, values);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await saveContact(org.slug, checked.value);
        onSaved();
      }}
    >
      {field('phone', 'Phone', { type: 'tel' })}
      {field('personalEmail', 'Personal email', { type: 'email' })}
      {field('address', 'Address', { multiline: true, minRows: 2 })}
      {field('emergencyContact', 'Emergency contact', { helperText: errors.emergencyContact ?? 'Name and phone number.' })}
    </FormDialog>
  );
}
