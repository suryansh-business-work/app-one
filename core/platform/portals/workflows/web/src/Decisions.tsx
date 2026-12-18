import { Card, canManage, DetailDrawer, FormDialog, KeyValues, ModuleDataTable, request, SectionHeader, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { at, runPage, type Decision } from './api.ts';
import { Status, when } from './common.tsx';

const choicesOf = (d: Decision) => (d.values.options ?? '').split('\n').filter(Boolean);

/** Was it right? With the better choice and a lesson every later decision hears. */
function Review({ org, decision, onClose, onSaved }: Readonly<{ org: string; decision: Decision; onClose: () => void; onSaved: () => void }>) {
  const { values: v } = decision;
  const [right, setRight] = useState(v.verdict !== 'wrong');
  const [better, setBetter] = useState(v.better ?? '');
  const [lesson, setLesson] = useState('');
  return (
    <FormDialog
      title="Was it right?" description={`It chose "${v.choice}".`} onClose={onClose}
      onSubmit={async () => {
        await request(at(org, `flow-decisions/${decision.id}`), { method: 'POST', body: { right, better: right ? '' : better, lesson } });
        onSaved();
      }}
    >
      <Stack spacing={1.5}>
        <RadioGroup row value={right ? 'right' : 'wrong'} onChange={(_, next) => setRight(next === 'right')} aria-label="Verdict">
          <FormControlLabel value="right" control={<Radio size="small" />} label="Right" />
          <FormControlLabel value="wrong" control={<Radio size="small" />} label="Wrong" />
        </RadioGroup>
        {!right && (
          <TextField select size="small" fullWidth label="Better" value={better} onChange={(e) => setBetter(e.target.value)}>
            {choicesOf(decision).filter((o) => o !== v.choice).map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}
          </TextField>
        )}
        <TextField
          size="small" fullWidth multiline minRows={2} label="Lesson (optional)" value={lesson} onChange={(e) => setLesson(e.target.value)}
          helperText="A rule for next time, such as: orders above 50,000 are always urgent. Later decisions of this workflow hear it."
        />
      </Stack>
    </FormDialog>
  );
}

/** What AI decided in runs, and what people think of it. */
export function Decisions({ title }: Readonly<{ title: string }>) {
  const { definition, org, session } = usePortal();
  const refetch = useRef<(() => void) | null>(null);
  const [open, setOpen] = useState<Decision | null>(null);
  const [judging, setJudging] = useState(false);
  const close = () => { setOpen(null); setJudging(false); };
  const v = open?.values;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Every choice AI made in a run. Say which were right: it counts in the trust of the workflow, and your lessons guide the next ones." />
      <Card>
        <ModuleDataTable
          module={definition.modules.find((m) => m.id === 'decisions')!} tableId="workflows.decisions" refetchRef={refetch}
          onRowClick={(r: PortalRecord) => setOpen(r as unknown as Decision)} emptyText="AI has decided nothing yet."
        />
      </Card>
      {open && v && (
        <DetailDrawer
          open onClose={close} title={v.question}
          footer={canManage(session, org) && <Button variant="contained" color="inherit" onClick={() => setJudging(true)}>Was it right?</Button>}
        >
          <Stack spacing={1.5}>
            <Status status={v.verdict} />
            <KeyValues items={[
              ['Chose', v.choice], ['By', v.madeBy === 'person' ? 'A person' : 'AI'], ['How sure', `${v.confidence ?? 0}%`], ['Choices', choicesOf(open).join(', ')],
              ['Better', v.better || '—'], ['Reviewed by', v.reviewedBy || '—'], ['Step', v.step || '—'], ['When', when(open.createdAt)],
            ]} />
            {v.reason && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{v.reason}</Typography>}
            {v.run && <Link component={RouterLink} to={runPage(org.slug, v.run)}>{`The run of ${v.workflow}`}</Link>}
          </Stack>
        </DetailDrawer>
      )}
      {open && judging && <Review org={org.slug} decision={open} onClose={() => setJudging(false)} onSaved={() => { close(); refetch.current!(); }} />}
    </Stack>
  );
}
