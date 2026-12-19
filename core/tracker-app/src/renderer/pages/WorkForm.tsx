import { Button, Stack, Typography } from '@mui/material';
import { yupResolver } from '@hookform/resolvers/yup';
import { useForm } from 'react-hook-form';
import { forms } from '../../shared/commands.ts';
import { t } from '../../shared/texts.ts';
import { useApp, useCall } from '../bridge.tsx';
import { Field, useSubmit } from '../kit/form.tsx';
import { ErrorLine } from '../kit/layout.tsx';
import { ProjectFields } from './ProjectFields.tsx';

/** Project, task and a note. Sending it starts recording, or goes over to the new choice while time is recorded. */
export function WorkForm() {
  const { projects, work, recording: { state } } = useApp();
  const call = useCall();
  const known = projects.find(({ id }) => id === work.project);
  const kept = { project: known?.id ?? '', task: known?.tasks.find(({ id }) => id === work.task)?.id ?? '', note: work.note };
  const form = useForm({ resolver: yupResolver(forms.work()), defaultValues: kept, values: kept, mode: 'onTouched' });
  const { onSubmit, error, busy } = useSubmit(form, ({ project, task, note }) => call('record.start', { project: project || null, task: task || null, note }));
  return (
    <Stack component="form" id="work" noValidate spacing={2.5} onSubmit={(event) => void onSubmit(event)}>
      <Typography variant="h2">{t('record.work')}</Typography>
      <ProjectFields form={form} />
      <Field form={form} name="note" label={t('record.note')} multiline minRows={2} maxRows={5} />
      <ErrorLine text={error} />
      {state !== 'stopped' && <Stack direction="row"><Button type="submit" loading={busy} disabled={!form.formState.isDirty}>{t('record.switch')}</Button></Stack>}
    </Stack>
  );
}
