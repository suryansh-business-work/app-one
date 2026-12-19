import { Button, Stack } from '@mui/material';
import { yupResolver } from '@hookform/resolvers/yup';
import { useForm } from 'react-hook-form';
import { PRESENCES } from '../../shared/api.ts';
import { forms } from '../../shared/commands.ts';
import { t } from '../../shared/texts.ts';
import { useApp, useCall } from '../bridge.tsx';
import { Field, useSubmit } from '../kit/form.tsx';
import { ErrorLine, Section } from '../kit/layout.tsx';

/** What the team sees about this person right now. */
export function PresenceForm() {
  const { presence } = useApp();
  const call = useCall();
  const now = { state: presence?.state ?? 'working', note: presence?.note ?? '' };
  const form = useForm({ resolver: yupResolver(forms.presence()), defaultValues: now, values: now, mode: 'onTouched' });
  const { onSubmit, error, busy } = useSubmit(form, (values) => call('presence.set', values));
  return (
    <Section title={t('presence.label')}>
      <Stack component="form" noValidate spacing={2.5} onSubmit={(event) => void onSubmit(event)}>
        <Field form={form} name="state" label={t('presence.state')} options={PRESENCES.map((value) => ({ value, label: t(`presence.${value}`) }))} />
        <Field form={form} name="note" label={t('presence.note')} autoComplete="off" />
        <ErrorLine text={error} />
        <Stack direction="row"><Button type="submit" loading={busy} disabled={!form.formState.isDirty}>{t('presence.set')}</Button></Stack>
      </Stack>
    </Section>
  );
}
