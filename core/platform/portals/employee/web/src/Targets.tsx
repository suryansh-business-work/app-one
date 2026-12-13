/** My targets: what HR set for each month, my report on it, and HR's review. */
import { Card, check, FormDialog, formatDate, KeyValues, SectionHeader, useApi, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { minePath, num, str, submitTarget, type Mine } from './api.ts';
import { Empty, Loading, Problem, Status } from './common.tsx';
import { targetSchema } from './schemas.ts';

export function Targets({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const mine = useApi<Mine>(minePath(org.slug, 'targets'));
  const [reporting, setReporting] = useState<PortalRecord | null>(null);

  if (mine.loading && !mine.data) return <Loading />;
  if (mine.error && !mine.data) return <Problem error={mine.error} retry={mine.reload} />;
  const items = mine.data?.items ?? [];
  const open = items.filter((t) => t.values.status === 'assigned').length;

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={open ? `${open} target${open === 1 ? '' : 's'} waiting for your report.` : 'Your monthly targets and how they were reviewed.'} />
      {items.length === 0 && <Empty>HR has not set you any targets yet.</Empty>}
      {items.map((t) => {
        const v = t.values;
        return (
          <Card key={t.id} title={`${str(v.title)} · ${str(v.month)}`} action={<Status value={v.status} />}>
            <Stack spacing={1}>
              {str(v.goal) && <Typography variant="body2">{str(v.goal)}</Typography>}
              <KeyValues
                columns={3}
                items={[
                  ['Due', str(v.dueDate) ? formatDate(str(v.dueDate)) : null],
                  ['Target value', num(v.targetValue)],
                  ['Achieved', num(v.achievedValue)],
                  ['My assessment', num(v.selfPercent) === null ? null : `${num(v.selfPercent)}%`],
                  ['Completion (HR)', num(v.completionPercent) === null ? null : `${num(v.completionPercent)}%`],
                  ['My comment', str(v.selfComment)],
                  ['HR\'s note', str(v.reviewNote)],
                ]}
              />
              {v.status === 'assigned' && (
                <div><Button variant="contained" color="inherit" size="small" onClick={() => setReporting(t)}>Report progress</Button></div>
              )}
            </Stack>
          </Card>
        );
      })}
      {reporting && (
        <SubmitTargetDialog
          target={reporting}
          onClose={() => setReporting(null)}
          onDone={() => {
            setReporting(null);
            mine.reload();
          }}
        />
      )}
    </Stack>
  );
}

export function SubmitTargetDialog({ target, onClose, onDone }: Readonly<{ target: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [percent, setPercent] = useState('');
  const [achieved, setAchieved] = useState('');
  const [comment, setComment] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  return (
    <FormDialog
      title="Report progress"
      description={`${str(target.values.title)} for ${str(target.values.month)}. HR reviews it; you cannot change it after sending.`}
      submitLabel="Send to HR"
      busyLabel="Sending…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const input = {
          selfPercent: percent.trim() === '' ? undefined : Number(percent),
          achievedValue: achieved.trim() === '' ? null : Number(achieved),
          selfComment: comment,
        };
        const checked = check(targetSchema, input);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await submitTarget(org.slug, target.id, checked.value);
        onDone();
      }}
    >
      <TextField label="How much is done (%)" type="number" value={percent} onChange={(e) => setPercent(e.target.value)} error={Boolean(errors.selfPercent)} helperText={errors.selfPercent} size="small" fullWidth />
      <TextField label="Achieved value" type="number" value={achieved} onChange={(e) => setAchieved(e.target.value)} error={Boolean(errors.achievedValue)} helperText={errors.achievedValue} size="small" fullWidth />
      <TextField label="What you achieved" value={comment} onChange={(e) => setComment(e.target.value)} error={Boolean(errors.selfComment)} helperText={errors.selfComment} size="small" fullWidth multiline minRows={3} />
    </FormDialog>
  );
}
