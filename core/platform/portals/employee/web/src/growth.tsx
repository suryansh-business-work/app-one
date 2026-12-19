/** My goals, my reviews and my trainings: what HR set, my part of it, and what my manager says. */
import { FormDialog, FormNumber, FormRadio, FormSwitch, FormText, formatDate, KeyValues, SectionHeader, useApi, useChoices, usePortal, useSchemaForm, Card, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import { useState, type ComponentType, type ReactNode } from 'react';
import { minePath, num, str, type Mine } from './api.ts';
import { Empty, Loaded, Said, Status } from './common.tsx';
import { reportGoal, reportTraining, sendSelfAssessment } from './people.ts';
import { goalSchema, selfSchema, trainingSchema } from './peopleSchemas.ts';

type DialogProps = Readonly<{ record: PortalRecord; onClose: () => void; onDone: () => void }>;

type ListProps = Readonly<{
  title: string;
  module: string;
  empty: string;
  /** The line under the title, from what waits for the person. */
  about: (waiting: number) => string;
  waits: (r: PortalRecord) => boolean;
  children: (r: PortalRecord) => ReactNode;
  /** The button of a card that opens the dialog; null when there is nothing to do. */
  action: (r: PortalRecord) => string | null;
  Dialog: ComponentType<DialogProps>;
}>;

/** The frame the three pages share: a card for each record with its status and what the person can do. */
function OwnList({ title, module, empty, about, waits, children, action, Dialog }: ListProps) {
  const { org } = usePortal();
  const mine = useApi<Mine>(minePath(org.slug, module));
  const [open, setOpen] = useState<PortalRecord | null>(null);
  return (
    <Loaded state={mine}>
      {({ items }) => (
        <Stack spacing={2}>
          <SectionHeader title={title} description={about(items.filter(waits).length)} />
          {items.length === 0 && <Empty>{empty}</Empty>}
          {items.map((r) => {
            const label = action(r);
            return (
              <Card key={r.id} title={str(r.values.title)} action={<Status value={r.values.status} />}>
                <Stack spacing={1.5}>
                  {children(r)}
                  {label && <div><Button size="small" color="inherit" variant={waits(r) ? 'contained' : 'outlined'} onClick={() => setOpen(r)}>{label}</Button></div>}
                </Stack>
              </Card>
            );
          })}
          {open && <Dialog record={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); mine.reload(); }} />}
        </Stack>
      )}
    </Loaded>
  );
}

const day = (v: unknown) => (str(v) ? formatDate(str(v)) : null);
const waiting = (n: number, one: string, many: string, none: string) => (n === 0 ? none : `${n} ${n === 1 ? one : many}`);

// ---- Goals ----

const isActive = (g: PortalRecord) => g.values.status === 'active';

export function GoalFacts({ goal }: Readonly<{ goal: PortalRecord }>) {
  const v = goal.values;
  const progress = num(v.progress) ?? 0;
  return (
    <>
      <LinearProgress variant="determinate" color="inherit" value={progress} aria-label={`Progress of ${str(v.title)}`} />
      <KeyValues columns={3} items={[['Progress', `${progress}%`], ['Due', day(v.dueDate)], ['Weight', num(v.weight) === null ? null : `${num(v.weight)}%`], ['Measured by', str(v.kpi)]]} />
      <Said label="What I reported">{v.progressNote}</Said>
      <Said label={`Note by ${str(v.managerBy) || 'the manager'}`}>{v.managerNote}</Said>
    </>
  );
}

function GoalDialog({ record, onClose, onDone }: DialogProps) {
  const { org } = usePortal();
  const form = useSchemaForm(goalSchema, {
    defaultValues: { progress: String(num(record.values.progress) ?? 0), note: str(record.values.progressNote), done: false },
    onSubmit: async ({ done, progress, note }) => {
      await reportGoal(org.slug, record.id, { done, progress, note });
      onDone();
    },
  });
  return (
    <FormDialog title="Report progress" description={str(record.values.title)} submitLabel="Save progress" busyLabel="Saving…" form={form} onClose={onClose}>
      <FormSwitch name="done" label="I reached this goal" hint="Your manager is told. A reached goal cannot be changed here any more." />
      {!form.watch('done') && <FormNumber name="progress" label="How far you are (%)" required />}
      <FormText name="note" label="What you did" multiline minRows={3} />
    </FormDialog>
  );
}

export function Goals({ title }: Readonly<{ title: string }>) {
  return (
    <OwnList
      title={title} module="goals" empty="HR has not set you any goals yet." waits={isActive} action={(g) => (isActive(g) ? 'Report progress' : null)} Dialog={GoalDialog}
      about={(n) => waiting(n, 'goal you work on.', 'goals you work on.', 'What you work towards, and how far you are.')}
    >
      {(g) => <><Said>{g.values.description}</Said><GoalFacts goal={g} /></>}
    </OwnList>
  );
}

// ---- Reviews ----

const waitsForMe = (r: PortalRecord) => r.values.status === 'not-started' || r.values.status === 'self-review';

/** What a finished (or running) review says. */
export function ReviewFacts({ review }: Readonly<{ review: PortalRecord }>) {
  const v = review.values;
  const ratings = useChoices('reviews', 'rating');
  return (
    <>
      <KeyValues columns={3} items={[['Due', day(v.dueDate)], ['Reviewer', str(v.reviewer)], ['Rating', ratings.label(v.rating)], ['Score', num(v.score) === null ? null : `${num(v.score)} of 10`]]} />
      <Said label="Goals of the review">{v.goals}</Said>
      <Said label="Self-assessment">{v.selfAssessment}</Said>
      <Said label="The manager’s assessment">{v.managerAssessment}</Said>
      <Said label="Next steps">{v.actionPlan}</Said>
      <Said label="Summary">{v.summary}</Said>
    </>
  );
}

function SelfDialog({ record, onClose, onDone }: DialogProps) {
  const { org } = usePortal();
  const form = useSchemaForm(selfSchema, {
    defaultValues: { assessment: str(record.values.selfAssessment) },
    onSubmit: async ({ assessment }) => {
      await sendSelfAssessment(org.slug, record.id, assessment);
      onDone();
    },
  });
  return (
    <FormDialog title="My part of the review" description={`${str(record.values.title)}. You can change it until your manager finishes the review.`} submitLabel="Send to my manager" busyLabel="Sending…" maxWidth="md" form={form} onClose={onClose}>
      <FormText name="assessment" label="What went well, what did not, and what you want to do next" required multiline minRows={8} />
    </FormDialog>
  );
}

export function Reviews({ title }: Readonly<{ title: string }>) {
  const action = (r: PortalRecord) => {
    if (waitsForMe(r)) return 'Write my part';
    return r.values.status === 'manager-review' ? 'Change my part' : null;
  };
  return (
    <OwnList
      title={title} module="reviews" empty="You have no reviews yet." waits={waitsForMe} action={action} Dialog={SelfDialog}
      about={(n) => waiting(n, 'review waits for your part.', 'reviews wait for your part.', 'Your performance reviews: your part, then your manager’s.')}
    >
      {(r) => <ReviewFacts review={r} />}
    </OwnList>
  );
}

// ---- Trainings ----

const isOpen = (t: PortalRecord) => t.values.status !== 'completed';

function TrainingDialog({ record, onClose, onDone }: DialogProps) {
  const { org } = usePortal();
  const form = useSchemaForm(trainingSchema, {
    defaultValues: { status: isOpen(record) ? 'in-progress' : 'completed', certificate: str(record.values.certificate), note: str(record.values.note) },
    onSubmit: async (values) => {
      await reportTraining(org.slug, record.id, values);
      onDone();
    },
  });
  return (
    <FormDialog title="Report on this training" description={str(record.values.title)} submitLabel="Save" busyLabel="Saving…" form={form} onClose={onClose}>
      <FormRadio name="status" label="Where you are" options={[{ value: 'in-progress', label: 'I started it', disabled: !isOpen(record) }, { value: 'completed', label: 'I finished it' }]} />
      <FormText name="certificate" type="url" label="Link to the certificate" />
      <FormText name="note" label="Note" multiline minRows={2} />
    </FormDialog>
  );
}

export function Trainings({ title }: Readonly<{ title: string }>) {
  const kinds = useChoices('trainings', 'category');
  return (
    <OwnList
      title={title} module="trainings" empty="You have no trainings yet." waits={isOpen} action={(t) => (isOpen(t) ? 'Report' : 'Add a certificate or note')} Dialog={TrainingDialog}
      about={(n) => waiting(n, 'training to finish.', 'trainings to finish.', 'What you learn, and by when.')}
    >
      {({ values: v }) => (
        <>
          <KeyValues columns={3} items={[
            ['Category', kinds.label(v.category)], ['By', str(v.provider)], ['Due', day(v.dueDate)], ['Finished', day(v.completedOn)], ['Must be done', v.mandatory === true ? 'Yes' : 'No'],
          ]} />
          {str(v.link) && <Link variant="body2" href={str(v.link)} target="_blank" rel="noreferrer">Open the training</Link>}
          {str(v.certificate) && <Link variant="body2" href={str(v.certificate)} target="_blank" rel="noreferrer">Open my certificate</Link>}
          <Said label="Note">{v.note}</Said>
        </>
      )}
    </OwnList>
  );
}
