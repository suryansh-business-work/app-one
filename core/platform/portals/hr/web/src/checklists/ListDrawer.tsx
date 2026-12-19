/** One checklist: its steps to tick, what its person still has to give back, and removing it. */
import { DetailDrawer, errorMessage, formatDate, formatDateTime, KeyValues, notifyError, StatusChip, useApi, useConfirm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrApi } from '../api.ts';
import { Loaded } from '../common.tsx';
import { listPath, OWNER, PURPOSE, removeList, tickStep, type Checklist, type OneList, type Step } from './api.ts';

function StepLine({ step, today, busy, onTick }: Readonly<{ step: Step; today: string; busy: boolean; onTick: (done: boolean) => void }>) {
  const late = !step.done && step.due < today;
  const about = [OWNER[step.owner], step.done && step.at ? `done ${formatDateTime(step.at)}${step.by ? ` by ${step.by}` : ''}` : `due ${formatDate(step.due)}`].join(' · ');
  return (
    <Stack component="li" direction="row" spacing={1} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
      <div>
        <FormControlLabel control={<Checkbox size="small" checked={step.done} disabled={busy} onChange={(e) => onTick(e.target.checked)} />} label={step.label} />
        <Typography variant="caption" color="text.secondary" component="div" sx={{ pl: 4, overflowWrap: 'anywhere' }}>{about}</Typography>
        {step.note && <Typography variant="body2" sx={{ pl: 4, overflowWrap: 'anywhere' }}>{step.note}</Typography>}
      </div>
      {late && <StatusChip tone="bad" label="Late" />}
    </Stack>
  );
}

type Props = Readonly<{ org: string; list: Checklist; today: string; onClose: () => void; onChanged: () => void }>;

export function ListDrawer({ org, list, today, onClose, onChanged }: Props) {
  const confirm = useConfirm();
  const state = useApi<OneList>(hrApi(org, listPath(list.id)));
  const [fresh, setFresh] = useState<OneList | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = { ...state, data: fresh ?? state.data };

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      onChanged();
    } catch (error) {
      notifyError(errorMessage(error));
    }
    setBusy(false);
  };
  const tick = (step: Step, done: boolean) => act(async () => setFresh(await tickStep(org, list.id, step.key, done)));
  const remove = async () => {
    if (!(await confirm({ title: `Remove “${list.title}”?`, message: 'Its ticks are gone for good. Nothing else of the person changes.', confirmLabel: 'Remove', destructive: true }))) return;
    await act(async () => {
      await removeList(org, list.id);
      onClose();
    });
  };

  return (
    <DetailDrawer open onClose={onClose} title={list.title} subtitle={list.employeeName} footer={<Button color="error" disabled={busy} onClick={() => void remove()}>Remove checklist</Button>}>
      <Loaded state={shown}>
        {(c) => (
          <Stack spacing={2}>
            <KeyValues items={[[c.purpose === 'leaving' ? 'Last working day' : 'Joining day', formatDate(c.baseDate)], ['Done', `${c.done} of ${c.total}`], ['For', PURPOSE[c.purpose]]]} />
            {c.held.length > 0 && c.purpose === 'leaving' && (
              <Alert severity="warning">
                Still to be given back: {c.held.map((h) => h.title).join(', ')}. The exit is finished only when all of it is back (Documents, “Returned on”).
              </Alert>
            )}
            <Stack component="ul" spacing={1} aria-label="Steps" sx={{ m: 0, p: 0, listStyle: 'none' }}>
              {c.steps.map((s) => <StepLine key={s.key} step={s} today={today} busy={busy} onTick={(done) => void tick(s, done)} />)}
            </Stack>
          </Stack>
        )}
      </Loaded>
    </DetailDrawer>
  );
}
