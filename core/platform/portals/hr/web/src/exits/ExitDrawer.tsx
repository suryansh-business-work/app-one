/** One exit: where it stands, what is still open, HR's notes, and the next steps. */
import { DetailDrawer, Form, formatDate, formatDateTime, FormMoney, FormSubmit, FormSwitch, FormText, KeyValues, notifySuccess, sectionPath, StatusChip, useChoices, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import Stepper from '@mui/material/Stepper';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import type { Rec } from '../api.ts';
import { caseSchema, lastDayText, saveExit, STAGE_TONE, stageName, STAGES, WITHDRAWN, type Exit } from './api.ts';
import { MoveDialog } from './Dialogs.tsx';

function Notes({ org, exit, onSaved }: Readonly<{ org: string; exit: Exit; onSaved: (e: Exit) => void }>) {
  const form = useSchemaForm(caseSchema, {
    defaultValues: { knowledgeTransferDone: exit.knowledgeTransferDone, documentsIssued: exit.documentsIssued, interviewNotes: exit.interviewNotes, settlement: exit.settlement === null ? '' : String(exit.settlement) },
    onSubmit: async (values) => {
      onSaved(await saveExit(org, exit, values));
      notifySuccess('Saved.');
    },
  });
  return (
    <Form form={form}>
      <FormSwitch name="knowledgeTransferDone" label="Work is handed over" />
      <FormSwitch name="documentsIssued" label="Leaving papers are given" hint="Such as the relieving letter and the service certificate." />
      <FormMoney name="settlement" label="Final settlement" hint="What is paid at the end. A minus sign means they owe it." />
      <FormText name="interviewNotes" label="Notes of the exit interview" multiline minRows={3} />
      <FormSubmit>Save notes</FormSubmit>
    </Form>
  );
}

/** What still stands between this exit and its end. */
function StillOpen({ org, exit }: Readonly<{ org: string; exit: Exit }>) {
  const { checklist, held } = exit;
  return (
    <>
      {held.length > 0 && <Alert severity="warning">Still to be given back: {held.map((h) => h.title).join(', ')}.</Alert>}
      {checklist && checklist.done < checklist.total && (
        <Alert severity="info">
          {`${checklist.done} of ${checklist.total} steps of the leaving checklist are done. `}
          <Link component={RouterLink} to={sectionPath(org, 'checklists')} color="inherit">Open checklists</Link>
        </Alert>
      )}
    </>
  );
}

type Props = Readonly<{ org: string; exit: Exit; people: Rec[]; onClose: () => void; onChanged: (e: Exit) => void }>;

export function ExitDrawer({ org, exit, people, onClose, onChanged }: Props) {
  const types = useChoices('employees', 'exitType');
  const [moving, setMoving] = useState<string | null>(null);
  const now = STAGES.findIndex((s) => s.value === exit.stage);
  // Before the approval only that; afterwards any other stage.
  const next = exit.open ? STAGES.filter((s, i) => (now === 0 ? i === 1 : i > 1 && i !== now)) : [];
  return (
    <DetailDrawer
      open onClose={onClose} title={exit.employeeName} subtitle={exit.employee} width="md" actions={<StatusChip label={stageName(exit.stage)} tone={STAGE_TONE[exit.stage]} />}
      footer={exit.open && (
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }} role="group" aria-label="Move this exit">
          {next.map((s) => <Button key={s.value} size="small" color="inherit" variant={s === STAGES[now + 1] ? 'contained' : 'outlined'} onClick={() => setMoving(s.value)}>{s.value === 'approved' ? 'Approve' : s.label}</Button>)}
          <Button size="small" color="error" onClick={() => setMoving(WITHDRAWN)}>They stay</Button>
        </Stack>
      )}
    >
      <Stack spacing={3}>
        {now >= 0 && (
          <Stepper activeStep={exit.open ? now : STAGES.length} orientation="vertical" aria-label="Stages">
            {STAGES.map((s) => <Step key={s.value}><StepLabel>{s.label}</StepLabel></Step>)}
          </Stepper>
        )}
        <StillOpen org={org} exit={exit} />
        <KeyValues items={[
          ['Exit type', types.label(exit.exitType)], ['Told HR on', exit.resignedOn && formatDate(exit.resignedOn)],
          ['Last working day', exit.lastDay && formatDate(exit.lastDay)], ['Time left', exit.open ? lastDayText(exit) : ''], ['Reason', exit.reason],
          ['Record', <Link key="r" variant="body2" component={RouterLink} to={`${sectionPath(org, 'people')}?employee=${encodeURIComponent(exit.employeeId)}`}>Open the employee</Link>],
        ]} />
        {exit.stage !== WITHDRAWN && <Notes key={exit.version} org={org} exit={exit} onSaved={onChanged} />}
        <Stack component="section" spacing={1} aria-label="What happened">
          <Typography variant="h3">What happened</Typography>
          {exit.log.map((s) => (
            <div key={`${s.at}-${s.stage}`}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{stageName(s.stage)}</Typography>
              <Typography variant="caption" color="text.secondary" component="div">{`${formatDateTime(s.at)} by ${s.by}`}</Typography>
              {s.note && <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{s.note}</Typography>}
            </div>
          ))}
        </Stack>
      </Stack>
      {moving && <MoveDialog org={org} exit={exit} stage={moving} people={people} onClose={() => setMoving(null)} onDone={(moved) => { setMoving(null); notifySuccess(`${moved.employeeName}: ${stageName(moved.stage)}.`); onChanged(moved); }} />}
    </DetailDrawer>
  );
}
