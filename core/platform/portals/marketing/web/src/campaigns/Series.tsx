/** A campaign that goes out again by itself: how often, when next, and what each time did. */
import { canManage, Card, formatDateTime, FormDateTime, FormDialog, FormNumber, FormSelect, FormSwitch, request, useApi, useConfirm, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { instant, localInput, Loading, plural, Problem, useRun } from '../common.tsx';
import { planSchema } from '../schemas.ts';
import { seriesPath, type Plan, type SeriesAnswer, type Series as Kept } from './api.ts';

const UNITS: Record<string, [string, string]> = { day: ['day', 'days'], week: ['week', 'weeks'], month: ['month', 'months'] };
const often = (p: Plan) => (p.every === 1 ? `Every ${p.unit}` : `Every ${plural(p.every, ...UNITS[p.unit]!)}`);

export function Series({ campaign, onOpen }: Readonly<{ campaign: string; onOpen: (id: string) => void }>) {
  const { org, session } = usePortal();
  const path = seriesPath(org.slug, campaign);
  const answer = useApi<SeriesAnswer>(path);
  const confirm = useConfirm();
  const [planning, setPlanning] = useState(false);
  const [busy, run] = useRun();
  if (!answer.data) return answer.error ? <Problem error={answer.error} retry={answer.reload} /> : <Loading />;
  const s = answer.data.series;
  const own = !s || s.campaign === campaign;
  const manager = canManage(session, org) && own;
  const stop = async () => {
    if (!(await confirm({ title: 'Stop repeating it?', message: 'What went out stays.', confirmLabel: 'Stop repeating', destructive: true }))) return;
    await run(() => request(`${path}/stop`, { method: 'POST', body: {} }), 'It does not go out again.');
    answer.reload();
  };
  return (
    <Card
      title="Send it again"
      action={manager && (
        <Stack direction="row" spacing={1}>
          {s?.next && <Button color="error" disabled={busy} onClick={() => void stop()}>Stop repeating</Button>}
          <Button variant={s ? 'text' : 'contained'} onClick={() => setPlanning(true)}>{s?.next ? 'Change' : 'Repeat it'}</Button>
        </Stack>
      )}
    >
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        Each time is a new campaign with this message, to whoever is in the audience then. What you change in this campaign counts from the next time on.
      </Typography>
      {!s && <Typography variant="body2">It goes out once.</Typography>}
      {!own && <Button onClick={() => onOpen(s.campaign)}>This is one time of a series. Open the campaign it repeats</Button>}
      {s && <State series={s} />}
      <Stack component="ul" spacing={1} sx={{ m: 0, mt: s?.runs.length ? 2 : 0, p: 0, listStyle: 'none' }}>
        {s?.runs.map((r) => (
          <Box key={`${r.at}${r.campaign}`} component="li" sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
            <Typography variant="body2" color={r.ok ? undefined : 'error'} sx={{ flexGrow: 1 }}>{formatDateTime(r.at)}: {r.note}</Typography>
            {r.campaign && r.campaign !== campaign && <Button size="small" onClick={() => onOpen(r.campaign)} aria-label={`Open the campaign of ${formatDateTime(r.at)}`}>Open</Button>}
          </Box>
        ))}
      </Stack>
      {planning && (
        <PlanDialog
          path={path}
          plan={s?.plan ?? null}
          onClose={() => setPlanning(false)}
          onDone={() => {
            setPlanning(false);
            answer.reload();
          }}
        />
      )}
    </Card>
  );
}

function State({ series: s }: Readonly<{ series: Kept }>) {
  return (
    <>
      <Typography variant="body1">{s.next ? `${often(s.plan)}, next ${formatDateTime(s.next)}` : `It no longer repeats: ${s.ended}`}</Typography>
      {s.next && s.plan.until && <Typography variant="body2">Until {formatDateTime(s.plan.until)}</Typography>}
      {s.next && s.plan.newOnly && <Typography variant="body2">Only people no earlier time reached.</Typography>}
    </>
  );
}

function PlanDialog({ path, plan, onClose, onDone }: Readonly<{ path: string; plan: Plan | null; onClose: () => void; onDone: () => void }>) {
  const form = useSchemaForm(planSchema, {
    defaultValues: { every: String(plan?.every ?? 1), unit: plan?.unit ?? 'week', first: '', until: localInput(plan?.until ?? ''), newOnly: plan?.newOnly ?? true },
    onSubmit: async (v) => {
      await request(path, { method: 'POST', body: { ...v, first: instant(v.first), until: instant(String(v.until)) } });
      onDone();
    },
  });
  return (
    <FormDialog
      title="Send it again and again"
      description="Every time it is sent to real people without asking you again. The audience, opt-outs, message limit and quiet hours count each time."
      submitLabel="Start repeating"
      onClose={onClose}
      form={form}
    >
      <FormNumber name="every" label="Every" />
      <FormSelect name="unit" label="Days, weeks or months" options={Object.entries(UNITS).map(([value, [, label]]) => ({ value, label }))} />
      <FormDateTime name="first" label="First time" hint="Later ones keep its day and hour." />
      <FormDateTime name="until" label="Until (optional)" />
      <FormSwitch name="newOnly" label="Only people no earlier time reached" />
    </FormDialog>
  );
}
