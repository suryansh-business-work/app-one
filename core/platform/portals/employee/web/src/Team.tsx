/** My team: what waits for my answer, who is here today, and how the goals, trainings and reviews of my own reports stand. */
import {
  Card, FormDialog, FormNumber, FormSelect, FormText, formatDate, SectionHeader, StatusChip, UrlTabs, useApi, useChoices, usePortal, useSchemaForm, type PortalRecord,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { AnswerDialog, type Decision } from './AnswerDialog.tsx';
import { decideTeamLeave, str } from './api.ts';
import { TeamSteps } from './care.tsx';
import { Empty, Loaded, Said, Status } from './common.tsx';
import { GoalFacts, ReviewFacts } from './growth.tsx';
import { leaveRange } from './Leave.tsx';
import { decideRequest, finishReview, noteGoal, teamOverviewPath, type Member, type TeamOverview } from './people.ts';
import { goalNoteSchema, managerSchema } from './peopleSchemas.ts';

type DialogProps = Readonly<{ record: PortalRecord; who: string; onClose: () => void; onDone: () => void }>;
/** What is open: an answer on leave or a request, a review to finish, a note on a goal. */
type Open = { kind: 'leave' | 'request'; record: PortalRecord; decision: Decision } | { kind: 'review' | 'goal'; record: PortalRecord };
type PartProps = Readonly<{ team: TeamOverview; nameOf: (r: PortalRecord) => string; onOpen: (open: Open) => void }>;

const LIST = { m: 0, p: 0, listStyle: 'none' } as const;

function ReviewDialog({ record, who, onClose, onDone }: DialogProps) {
  const { org } = usePortal();
  const ratings = useChoices('reviews', 'rating');
  const form = useSchemaForm(managerSchema, {
    defaultValues: { rating: '', score: '', assessment: '', actionPlan: '' },
    onSubmit: async (values) => {
      await finishReview(org.slug, record.id, values);
      onDone();
    },
  });
  return (
    <FormDialog
      title={`Finish the review of ${who}`} description={`${str(record.values.title)}. They read it as soon as you finish it, and it cannot be changed here afterwards.`}
      submitLabel="Finish review" busyLabel="Sending…" maxWidth="md" form={form} onClose={onClose}
    >
      <Said label="Their own part">{record.values.selfAssessment}</Said>
      <FormSelect name="rating" label="Rating" required options={ratings.options} />
      <FormNumber name="score" label="Score (0 to 10)" />
      <FormText name="assessment" label="Your assessment" required multiline minRows={5} />
      <FormText name="actionPlan" label="Next steps" multiline minRows={3} />
    </FormDialog>
  );
}

function GoalNoteDialog({ record, who, onClose, onDone }: DialogProps) {
  const { org } = usePortal();
  const form = useSchemaForm(goalNoteSchema, {
    defaultValues: { note: str(record.values.managerNote) },
    onSubmit: async ({ note }) => {
      await noteGoal(org.slug, record.id, note);
      onDone();
    },
  });
  return (
    <FormDialog title="Note on a goal" description={`${str(record.values.title)}, ${who}`} submitLabel="Save note" busyLabel="Saving…" form={form} onClose={onClose}>
      <FormText name="note" label="What you want to say" required multiline minRows={3} />
    </FormDialog>
  );
}

/** Who and what on the left, the buttons or the state on the right. */
function Line({ title, about, children }: Readonly<{ title: string; about: string; children: ReactNode }>) {
  return (
    <Stack component="li" direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
      <div>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{title}</Typography>
        <Typography variant="caption" color="text.secondary" component="div" sx={{ overflowWrap: 'anywhere' }}>{about}</Typography>
      </div>
      <Stack direction="row" spacing={1}>{children}</Stack>
    </Stack>
  );
}

function Lines<T>({ title, items, children }: Readonly<{ title: string; items: T[]; children: (item: T) => ReactNode }>) {
  if (items.length === 0) return null;
  return <Card title={title}><Stack component="ul" spacing={1.5} sx={LIST}>{items.map(children)}</Stack></Card>;
}

const ANSWERS: Array<[Decision, string]> = [['approved', 'Approve'], ['declined', 'Decline']];

const countOf = ({ leave, requests, reviews, steps }: TeamOverview['waiting']) => leave.length + requests.length + reviews.length + steps.length;

function Waiting({ team, nameOf, onOpen, onReload }: PartProps & Readonly<{ onReload: () => void }>) {
  const leaveKinds = useChoices('leave-requests', 'leaveType');
  const requestKinds = useChoices('requests', 'type');
  const { leave, requests, reviews, steps } = team.waiting;
  if (countOf(team.waiting) === 0) return <Empty>Nothing waits for your answer.</Empty>;
  const buttons = (kind: 'leave' | 'request', record: PortalRecord, title: string) => ANSWERS.map(([decision, label]) => (
    <Button key={decision} size="small" color="inherit" variant="outlined" aria-label={`${label}: ${title}`} onClick={() => onOpen({ kind, record, decision })}>{label}</Button>
  ));
  return (
    <Stack spacing={2}>
      <Lines title="Leave" items={leave}>
        {(r) => {
          const title = `${nameOf(r)}, ${leaveKinds.label(r.values.leaveType)}`;
          return <Line key={r.id} title={title} about={`${leaveRange(r)}: ${str(r.values.summary)}`}>{buttons('leave', r, title)}</Line>;
        }}
      </Lines>
      <Lines title="Requests" items={requests}>
        {(r) => {
          const title = str(r.values.title);
          const about = [nameOf(r), requestKinds.label(r.values.type), str(r.values.neededBy) && `needed by ${formatDate(str(r.values.neededBy))}`, str(r.values.details)];
          return <Line key={r.id} title={title} about={about.filter(Boolean).join(' · ')}>{buttons('request', r, title)}</Line>;
        }}
      </Lines>
      <Lines title="Reviews to finish" items={reviews}>
        {(r) => (
          <Line key={r.id} title={nameOf(r)} about={str(r.values.title)}>
            <Button size="small" color="inherit" variant="outlined" aria-label={`Write my part for ${nameOf(r)}`} onClick={() => onOpen({ kind: 'review', record: r })}>Write my part</Button>
          </Line>
        )}
      </Lines>
      {steps.length > 0 && <Card title="Joining and leaving"><TeamSteps steps={steps} onDone={onReload} /></Card>}
    </Stack>
  );
}

function People({ members }: Readonly<{ members: Member[] }>) {
  const marks = useChoices('attendance', 'status');
  const here = (m: Member) => {
    if (m.onLeave) return <StatusChip label="On leave" tone="info" />;
    return m.attendance ? <StatusChip label={marks.label(m.attendance)} tone="good" /> : <StatusChip label="No mark yet" />;
  };
  return (
    <Lines title="Today" items={members}>
      {(m) => <Line key={m.email} title={m.name ?? m.email} about={[m.jobTitle, !m.direct && 'you stand in for their manager'].filter(Boolean).join(' · ')}>{here(m)}</Line>}
    </Lines>
  );
}

function Growth({ team, nameOf, onOpen }: PartProps) {
  return (
    <Stack spacing={2}>
      <Card title="Goals">
        {team.goals.length === 0 && <Empty>No goals are set for your team.</Empty>}
        <Stack spacing={3}>
          {team.goals.map((g) => (
            <Stack key={g.id} spacing={1}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="subtitle2" component="h3">{`${str(g.values.title)}, ${nameOf(g)}`}</Typography>
                <Status value={g.values.status} />
              </Stack>
              <GoalFacts goal={g} />
              <div>
                <Button size="small" color="inherit" variant="outlined" aria-label={`Write a note on ${str(g.values.title)}`} onClick={() => onOpen({ kind: 'goal', record: g })}>Write a note</Button>
              </div>
            </Stack>
          ))}
        </Stack>
      </Card>
      {team.trainings.length === 0 && <Empty>Your team has finished every training.</Empty>}
      <Lines title="Trainings to finish" items={team.trainings}>
        {(t) => {
          const due = str(t.values.dueDate);
          return (
            <Line key={t.id} title={str(t.values.title)} about={[nameOf(t), due && `due ${formatDate(due)}`].filter(Boolean).join(' · ')}>
              {due && due < team.today ? <StatusChip label="Late" tone="bad" /> : <Status value={t.values.status} />}
            </Line>
          );
        }}
      </Lines>
    </Stack>
  );
}

function Reviews({ team, nameOf }: Omit<PartProps, 'onOpen'>) {
  if (team.reviews.length === 0) return <Empty>No reviews of your team yet.</Empty>;
  return (
    <Stack spacing={1.5}>
      {team.reviews.map((r) => (
        <Card key={r.id} title={`${nameOf(r)}, ${str(r.values.title)}`} action={<Status value={r.values.status} />}><Stack spacing={1.5}><ReviewFacts review={r} /></Stack></Card>
      ))}
    </Stack>
  );
}

/** The dialog of what is open. */
function Dialogs({ open, who, onClose, onDone }: Readonly<{ open: Open; who: string; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const { kind, record } = open;
  const rest = { onClose, onDone };
  if (!('decision' in open)) {
    const Dialog = kind === 'review' ? ReviewDialog : GoalNoteDialog;
    return <Dialog record={record} who={who} {...rest} />;
  }
  const leave = kind === 'leave';
  return (
    <AnswerDialog
      what={kind} decision={open.decision} {...rest}
      about={leave ? `${who}, ${leaveRange(record)}. HR sees your answer and has the last word.` : `${who}: ${str(record.values.title)}. Whoever handles it sees your answer.`}
      send={(body) => (leave ? decideTeamLeave : decideRequest)(org.slug, record.id, body)}
    />
  );
}

export function TeamPage({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const state = useApi<TeamOverview>(teamOverviewPath(org.slug));
  const [open, setOpen] = useState<Open | null>(null);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What waits for your answer, who is here today and how your people are doing." />
      <Loaded state={state}>
        {(team) => {
          if (team.members.length === 0) return <Empty>Nobody reports to you, and you stand in for nobody today.</Empty>;
          const names = new Map(team.members.map((m) => [m.email.toLowerCase(), m.name]));
          const nameOf = (r: PortalRecord) => names.get(str(r.values.employee).toLowerCase()) ?? str(r.values.employee);
          const part = { team, nameOf, onOpen: setOpen };
          return (
            <Stack spacing={2}>
              {team.standsInFor.length > 0 && <Alert severity="info">{`Today you also answer for ${team.standsInFor.join(', ')}.`}</Alert>}
              <UrlTabs label="My team" items={[
                { value: 'waiting', label: 'To answer', count: countOf(team.waiting), content: <Waiting {...part} onReload={state.reload} /> },
                { value: 'people', label: 'People', count: team.members.length, content: <People members={team.members} /> },
                { value: 'growth', label: 'Goals and trainings', content: <Growth {...part} /> },
                { value: 'reviews', label: 'Reviews', content: <Reviews team={team} nameOf={nameOf} /> },
              ]} />
              {open && <Dialogs open={open} who={nameOf(open.record)} onClose={() => setOpen(null)} onDone={() => { setOpen(null); state.reload(); }} />}
            </Stack>
          );
        }}
      </Loaded>
    </Stack>
  );
}
