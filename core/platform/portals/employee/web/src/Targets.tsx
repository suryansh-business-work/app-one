/** My targets: what HR set for each month, my report on it, and HR's review. */
import { Card, check, FormDialog, formatDate, KeyValues, RepeatingRows, SectionHeader, SliderField, useApi, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { jsonList, minePath, num, str, submitTarget, type Achievement, type Mine } from './api.ts';
import { Empty, Loading, Problem, Status } from './common.tsx';
import { targetSchema } from './schemas.ts';

/** Until HR reviews a target, its report can be sent again. */
export const canReport = (t: PortalRecord): boolean => t.values.status === 'assigned' || t.values.status === 'submitted';

export function Targets({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const mine = useApi<Mine>(minePath(org.slug, 'targets'));
  const [reporting, setReporting] = useState<PortalRecord | null>(null);

  if (mine.loading && !mine.data) return <Loading />;
  if (mine.error && !mine.data) return <Problem error={mine.error} retry={mine.reload} />;
  const items = mine.data!.items;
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
              {str(v.goal) && <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>{str(v.goal)}</Typography>}
              <KeyValues
                columns={3}
                items={[
                  ['Due', str(v.dueDate) ? formatDate(str(v.dueDate)) : null],
                  ['Target value', num(v.targetValue)],
                  ['Achieved', num(v.achievedValue)],
                  ['My assessment', num(v.selfPercent) === null ? null : `${num(v.selfPercent)}%`],
                  ['Completion (HR)', num(v.completionPercent) === null ? null : `${num(v.completionPercent)}%`],
                  ['HR\'s note', str(v.reviewNote)],
                ]}
              />
              {str(v.selfComment) && (
                <div>
                  <Typography variant="caption" color="text.secondary">My report</Typography>
                  <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>{str(v.selfComment)}</Typography>
                </div>
              )}
              {canReport(t) && (
                <div><Button variant={v.status === 'assigned' ? 'contained' : 'outlined'} color="inherit" size="small" onClick={() => setReporting(t)}>{v.status === 'assigned' ? 'Report progress' : 'Correct my report'}</Button></div>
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
  const v = target.values;
  const [percent, setPercent] = useState(num(v.selfPercent) ?? 0);
  const [achieved, setAchieved] = useState(String(num(v.achievedValue) ?? ''));
  const [comment, setComment] = useState(str(v.reportNote) || str(v.selfComment));
  const [rows, setRows] = useState<Achievement[]>(() => jsonList<Achievement>(v.achievements));
  const [errors, setErrors] = useState<Record<string, string>>({});

  return (
    <FormDialog
      title="Report progress"
      description={`${str(v.title)} for ${str(v.month)}. You can correct it until HR reviews it.`}
      submitLabel="Send to HR"
      busyLabel="Sending…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const input = {
          selfPercent: percent,
          achievedValue: achieved.trim() === '' ? null : Number(achieved),
          selfComment: comment,
          achievements: rows,
        };
        const checked = check(targetSchema, input);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await submitTarget(org.slug, target.id, { ...checked.value, version: target.version });
        onDone();
      }}
    >
      <SliderField label="How much is done" value={percent} onChange={setPercent} min={0} max={100} unit="%" />
      <TextField label="Achieved value" type="number" value={achieved} onChange={(e) => setAchieved(e.target.value)} error={Boolean(errors.achievedValue)} helperText={errors.achievedValue} size="small" fullWidth />
      <TextField label="What you achieved" value={comment} onChange={(e) => setComment(e.target.value)} error={Boolean(errors.selfComment)} helperText={errors.selfComment} size="small" fullWidth multiline minRows={3} />
      <RepeatingRows
        label="Achievements"
        prefix="achievements"
        rows={rows}
        onChange={setRows}
        newRow={() => ({ title: '', details: '' })}
        rowTitle={(_, i) => `Achievement ${i + 1}`}
        addLabel="Add an achievement"
        max={30}
        errors={errors}
        error={errors.achievements}
        renderRow={(row, r) => (
          <Stack spacing={1}>
            <TextField label="Achievement" value={row.title} onChange={(e) => r.set('title', e.target.value)} error={Boolean(r.errors.title)} helperText={r.errors.title} size="small" fullWidth />
            <TextField label="Details" value={row.details} onChange={(e) => r.set('details', e.target.value)} error={Boolean(r.errors.details)} helperText={r.errors.details} size="small" fullWidth multiline />
          </Stack>
        )}
      />
    </FormDialog>
  );
}
