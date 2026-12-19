/**
 * My record: the signed-in person's HR record. Job, pay account and dates change only through HR; the contact
 * details and the emergency contact are theirs to change (HR's record follows).
 */
import { Card, check, formatDate, KeyValues, SectionHeader, StatusChip, FormDialog, useApi, useChoices, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { mePath, saveContact, str, num, type ContactInput, type Me } from './api.ts';
import { BalanceTable, Loading, NoRecord, Problem } from './common.tsx';
import { contactSchema } from './schemas.ts';

const STATUS: Record<string, string> = { onboarding: 'Onboarding', active: 'Active', 'on-notice': 'On notice', exited: 'Exited' };
const day = (v: unknown) => (str(v) ? formatDate(str(v)) : null);

export function MyRecord({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const employment = useChoices('profiles', 'employmentType');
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
            ['Manager', me.data?.managerName ?? str(v.managerEmail)],
            ['Location', str(v.location)],
            ['Employment', employment.label(v.employmentType)],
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
            ['Current address', str(v.address)],
            ['Permanent address', str(v.permanentAddress)],
            ['Emergency contact', str(v.emergencyContact)],
          ]}
        />
      </Card>
      <Card title="Salary account and tax">
        <KeyValues
          items={[
            ['Account holder', str(v.bankAccountName)],
            ['Account', str(v.bankAccountMasked)],
            ['IFSC', str(v.ifsc)],
            ['Bank', str(v.bankName)],
            ['PAN', str(v.panMasked)],
            ['UAN (provident fund)', str(v.uanMasked)],
          ]}
        />
      </Card>
      <Card title={me.data?.balances ? `Leave balances ${formatDate(me.data.balances.from)} – ${formatDate(me.data.balances.to)}` : 'Leave balances'}>
        <BalanceTable balances={me.data?.balances?.balances ?? []} />
      </Card>
      {editing && (
        <ContactDialog
          profile={profile}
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

export function ContactDialog({ profile, onClose, onSaved }: Readonly<{ profile: PortalRecord; onClose: () => void; onSaved: () => void }>) {
  const { org } = usePortal();
  const v = profile.values;
  // What HR wrote in one line, before its parts were filled in here.
  const hrLine = str(v.emergencyName) ? '' : str(v.emergencyContact);
  const [values, setValues] = useState<ContactInput>(() => ({
    phone: str(v.phone), personalEmail: str(v.personalEmail), address: str(v.address), permanentAddress: str(v.permanentAddress),
    emergencyName: str(v.emergencyName), emergencyRelation: str(v.emergencyRelation), emergencyPhone: str(v.emergencyPhone),
  }));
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
        await saveContact(org.slug, { ...checked.value, version: profile.version });
        onSaved();
      }}
    >
      {field('phone', 'Phone', { type: 'tel' })}
      {field('personalEmail', 'Personal email', { type: 'email' })}
      {field('address', 'Current address', { multiline: true, minRows: 2 })}
      {field('permanentAddress', 'Permanent address', { multiline: true, minRows: 2 })}
      <Typography variant="subtitle2">Emergency contact</Typography>
      {hrLine && <Typography variant="caption" color="text.secondary">{`HR has: ${hrLine}. Fill in all three to replace it.`}</Typography>}
      {field('emergencyName', 'Name')}
      <Stack direction="row" spacing={1.5}>
        {field('emergencyRelation', 'Relation')}
        {field('emergencyPhone', 'Their phone', { type: 'tel' })}
      </Stack>
    </FormDialog>
  );
}
