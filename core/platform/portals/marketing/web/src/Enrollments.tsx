/** Enrollments: who is in which sequence, every step they got, and pausing, resuming or taking them out. */
import { canManage, DetailDrawer, formatDateTime, KeyValues, ModuleDataTable, notifySuccess, notifyWarning, SectionHeader, useConfirm, usePortal, type BulkAction, type DataColumn, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { enrollmentAction, num, str } from './api.ts';
import { Status, useModule, useRun } from './common.tsx';

type Action = 'pause' | 'resume' | 'remove';
type Entry = { at: string; kind: string; step: number; text: string };
const DONE: Record<Action, string> = { pause: 'Paused.', resume: 'It goes on.', remove: 'Taken out of the sequence.' };
/** What a person can still do in each state. */
const MOVES: Record<string, Action[]> = { active: ['pause', 'remove'], paused: ['resume', 'remove'], failed: ['resume', 'remove'] };
const REST: Action[] = ['remove'];
const LABEL: Record<Action, string> = { pause: 'Pause', resume: 'Resume', remove: 'Take out' };

const historyOf = (r: PortalRecord): Entry[] => (str(r.values.history) ? (JSON.parse(str(r.values.history)) as Entry[]) : []).toReversed();
const own = (all: DataColumn<PortalRecord>[]) => all.filter((c) => !['history', 'waitingTask'].includes(c.field));

export function Enrollments({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const manager = canManage(session, org);
  const module = useModule('enrollments');
  const confirm = useConfirm();
  const reload = useRef<(() => void) | null>(null);
  const [open, setOpen] = useState<PortalRecord | null>(null);
  const [busy, run] = useRun();

  const act = async (r: PortalRecord, action: Action) => {
    if (action === 'remove' && !(await confirm({ title: 'Take this person out?', message: 'They get no more steps of this sequence.', confirmLabel: 'Take out', destructive: true }))) return;
    if (!(await run(() => enrollmentAction(org.slug, r.id, action), DONE[action]))) return;
    setOpen(null);
    reload.current!();
  };
  const many = (action: Action, done: string, confirmText?: (n: number) => string): BulkAction<PortalRecord> => ({
    id: action,
    label: LABEL[action],
    scopes: ['rows'],
    destructive: action === 'remove',
    confirm: confirmText,
    run: async (s) => {
      const results = await Promise.allSettled((s as Extract<typeof s, { kind: 'rows' }>).ids.map((id) => enrollmentAction(org.slug, id, action)));
      const failed = results.filter((x) => x.status === 'rejected').length;
      if (failed > 0) notifyWarning(`${results.length - failed} ${done}, ${failed} could not change.`);
      else notifySuccess(`${results.length} ${done}.`);
      reload.current!();
    },
  });
  const v = open?.values ?? {};
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Who is in which sequence and what they got. Open one for its history." />
      <ModuleDataTable
        module={module}
        tableId="marketing-enrollments"
        columns={own}
        refetchRef={reload}
        onRowClick={setOpen}
        bulkActions={manager ? [many('pause', 'paused'), many('resume', 'go on'), many('remove', 'taken out', (n) => `Take ${n} people out of their sequences?`)] : []}
        emptyText="Nobody is in a sequence yet. Enroll contacts under Sequences."
      />
      {open && (
        <DetailDrawer
          open
          onClose={() => setOpen(null)}
          title={str(v.title)}
          footer={manager && (MOVES[str(v.status)] ?? REST).map((a) => <Button key={a} disabled={busy} color={a === 'remove' ? 'error' : 'primary'} onClick={() => void act(open, a)}>{LABEL[a]}</Button>)}
        >
          <Stack spacing={2}>
            <div><Status value={v.status} /></div>
            <KeyValues items={[
              ['Sequence', open.refs?.sequence?.title ?? null],
              ['Contact', open.refs?.contact?.title ?? null],
              ['Steps done', num(v.stepIndex)],
              ['Next step', str(v.nextAt) ? formatDateTime(str(v.nextAt)) : null],
            ]}
            />
            <Typography variant="h3" component="h3">History</Typography>
            <Stack component="ol" spacing={1} sx={{ m: 0, pl: 0, listStyle: 'none' }}>
              {historyOf(open).map((h, i) => <Typography key={`${h.at}${i}`} component="li" variant="body2">{formatDateTime(h.at)}: {h.text}</Typography>)}
            </Stack>
          </Stack>
        </DetailDrawer>
      )}
    </Stack>
  );
}
