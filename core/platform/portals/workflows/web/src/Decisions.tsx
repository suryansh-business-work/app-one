import {
  canManage, Card, DetailDrawer, FormDialog, FormRadio, FormSelect, FormText, KeyValues, ModuleDataTable, type PortalRecord, request, SectionHeader, usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { at, runPage, type Decision } from './api.ts';
import { Status, when } from './common.tsx';

const REVIEW = y.object({ verdict: y.string().defined(), better: y.string().defined(), lesson: y.string().trim().defined() });
const choicesOf = (d: Decision) => (d.values.options ?? '').split('\n').filter(Boolean);

/** Was it right? With the better choice and a lesson every later decision hears. */
function Review({ org, decision, onClose, onSaved }: Readonly<{ org: string; decision: Decision; onClose: () => void; onSaved: () => void }>) {
  const { values: v } = decision;
  const form = useSchemaForm(REVIEW, {
    defaultValues: { verdict: v.verdict === 'wrong' ? 'wrong' : 'right', better: v.better ?? '', lesson: '' },
    onSubmit: async ({ verdict, better, lesson }) => {
      const right = verdict === 'right';
      await request(at(org, `flow-decisions/${decision.id}`), { method: 'POST', body: { right, better: right ? '' : better, lesson } });
      onSaved();
    },
  });
  return (
    <FormDialog title="Was it right?" description={`It chose "${v.choice}".`} onClose={onClose} form={form}>
      <FormRadio name="verdict" label="Verdict" row options={[{ value: 'right', label: 'Right' }, { value: 'wrong', label: 'Wrong' }]} />
      {form.watch('verdict') === 'wrong' && <FormSelect name="better" label="Better" options={choicesOf(decision).filter((o) => o !== v.choice).map((value) => ({ value, label: value }))} />}
      <FormText
        name="lesson" label="Lesson (optional)" multiline minRows={2}
        hint="A rule for next time, such as: orders above 50,000 are always urgent. Later decisions of this workflow hear it."
      />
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
