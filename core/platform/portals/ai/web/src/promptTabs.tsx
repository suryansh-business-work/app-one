/** The tabs of one prompt: its text and a try-out, the AI's review, every earlier version, how it is used, and its public links. */
import { Card, DayBars, ScoreRing, sectionPath, Stat, StatusChip, useConfirm, usePortal, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  closeShare, promptAction, promptDays, promptPath, sharesPath,
  type Count, type Preview, type PromptAnalytics, type PromptDetail, type PromptVersion, type Review, type Share,
} from './api.ts';
import { Columns, count, DailyBars, Empty, Figures, Loaded, RangePicker, Rows, usd, useAct, useIsAdmin, when } from './common.tsx';
import { diffLines } from './diff.ts';
import { appName, PromptText } from './promptParts.tsx';

export type PromptTab = Readonly<{ prompt: PromptDetail; reload: () => void }>;

/* ---------------------------------------------------------------- overview */

/** Fill in the placeholders to see what the model gets. */
function TryOut({ prompt }: Readonly<{ prompt: PromptDetail }>) {
  const { org } = usePortal();
  const act = useAct();
  const [vars, setVars] = useState<Record<string, string>>({});
  const [shown, setShown] = useState<Preview | null>(null);
  const show = () => act(async () => setShown(await promptAction<Preview>(org.slug, prompt.id, 'preview', { vars })), 'Filled in.');
  return (
    <Card title="Try it with your own values">
      <Stack spacing={1.5}>
        {prompt.variables.map((name) => <TextField key={name} label={name} value={vars[name] ?? ''} onChange={(e) => setVars({ ...vars, [name]: e.target.value })} multiline />)}
        <Button variant="outlined" color="inherit" sx={{ alignSelf: 'flex-start' }} onClick={() => void show()}>Fill in the prompt</Button>
        {shown && (
          <>
            {shown.missing.length > 0 && <Alert severity="info">{`Still empty: ${shown.missing.join(', ')}.`}</Alert>}
            <PromptText text={shown.rendered} label="Filled-in prompt" />
            <Typography variant="caption" color="text.secondary">{`${count(shown.tokens)} tokens or so.`}</Typography>
          </>
        )}
      </Stack>
    </Card>
  );
}

export function PromptOverview({ prompt }: PromptTab) {
  const { org } = usePortal();
  return (
    <Stack spacing={1.5}>
      {prompt.description && <Typography variant="body2">{prompt.description}</Typography>}
      <PromptText text={prompt.prompt} />
      {prompt.variables.length > 0 && <TryOut prompt={prompt} />}
      {prompt.features && (
        <Card title="Sent by">
          <Rows
            label="Features that send it" rows={prompt.features} id={(f) => f.id} empty="No AI feature sends this prompt."
            cols={[
              { head: 'Feature', cell: (f) => <Link to={`${sectionPath(org.slug, 'features-dashboard')}?feature=${encodeURIComponent(f.id)}`}>{f.name}</Link> },
              { head: 'Calls', num: true, cell: (f) => count(f.calls) },
              { head: 'Cost', num: true, cell: (f) => usd(f.costUsd) },
            ]}
          />
        </Card>
      )}
      {prompt.usage && <Card title="Cost per day"><DailyBars days={prompt.usage} /></Card>}
    </Stack>
  );
}

/* ----------------------------------------------------------------- quality */

function Points({ title, items }: Readonly<{ title: string; items: string[] }>) {
  return (
    <Card title={title}>
      {items.length === 0 ? <Empty>Nothing to add.</Empty> : <Box component="ul" sx={{ m: 0, pl: 2.5 }}>{items.map((p) => <li key={p}><Typography variant="body2">{p}</Typography></li>)}</Box>}
    </Card>
  );
}

export function PromptQuality({ prompt, reload }: PromptTab) {
  const { org } = usePortal();
  const act = useAct();
  const [busy, setBusy] = useState(false);
  const { review } = prompt;
  const ask = async () => {
    setBusy(true);
    if (await act(() => promptAction<Review>(org.slug, prompt.id, 'review', { again: review !== null }), 'The AI reviewed this prompt.')) reload();
    setBusy(false);
  };
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
        <ScoreRing score={review?.score} size={72} label="Quality" />
        <Box sx={{ flex: '1 1 200px', minWidth: 0 }}>
          <Typography variant="body2">{review ? review.summary : 'The AI can score this prompt from 0 to 100 and say what to change.'}</Typography>
          {review && <Typography variant="caption" color="text.secondary">{`${when(review.at)} · asked by ${review.by}`}</Typography>}
        </Box>
        {prompt.canEdit && <Button variant="contained" disabled={busy} onClick={() => void ask()}>{busy ? 'Reviewing…' : review ? 'Review again' : 'Review with AI'}</Button>}
      </Stack>
      {review?.stale && <Alert severity="info">The prompt has changed since this review.</Alert>}
      {review && <Columns><Points title="What is good" items={review.strengths} /><Points title="What to change" items={review.improvements} /></Columns>}
    </Stack>
  );
}

/* ----------------------------------------------------------------- history */

const PART: Record<string, string> = { title: 'title', prompt: 'text', model: 'model', role: 'turn' };
const LINE = { same: [' ', 'transparent'], added: ['+', 'success.main'], removed: ['-', 'error.main'] } as const;

function Difference({ before, after }: Readonly<{ before: string; after: string }>) {
  return (
    <Box component="ul" aria-label="What changed in the text" sx={{ m: 0, p: 0, listStyle: 'none', fontSize: '0.875rem' }}>
      {diffLines(before, after).map((l, i) => (
        <Box key={i} component="li" sx={{ display: 'flex', gap: 1, borderLeft: 3, borderColor: LINE[l.kind][1], pl: 1, whiteSpace: 'pre-wrap' }}>
          <span role="img" aria-label={l.kind}>{LINE[l.kind][0]}</span>
          <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{l.text}</Box>
        </Box>
      ))}
    </Box>
  );
}

function VersionCard({ v, older, canEdit, onRestore }: Readonly<{ v: PromptVersion; older?: PromptVersion; canEdit: boolean; onRestore: () => void }>) {
  const [open, setOpen] = useState(false);
  const differs = older && v.changed.includes('prompt');
  return (
    <Card
      title={`Version ${v.version}`}
      action={(
        <>
          {v.current && <StatusChip label="In use" tone="good" />}
          <Button color="inherit" aria-expanded={open} aria-label={`${open ? 'Close' : 'Show'} version ${v.version}`} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Show'}</Button>
        </>
      )}
    >
      <Typography variant="body2" color="text.secondary">
        {`${when(v.at)} · ${v.by} · ${v.changed.length ? `changed the ${v.changed.map((c) => PART[c]).join(', ')}` : 'the oldest version kept'}`}
      </Typography>
      {open && (
        <Stack spacing={1.5} sx={{ mt: 1.5, alignItems: 'stretch' }}>
          {differs ? <Difference before={older.prompt} after={v.prompt} /> : <PromptText text={v.prompt} label={`Text of version ${v.version}`} />}
          {!v.current && canEdit && <Button variant="outlined" color="inherit" sx={{ alignSelf: 'flex-start' }} onClick={onRestore}>Bring this version back</Button>}
        </Stack>
      )}
    </Card>
  );
}

export function PromptHistory({ prompt, reload }: PromptTab) {
  const { org } = usePortal();
  const act = useAct();
  const confirm = useConfirm();
  const restore = async ({ version }: PromptVersion) => {
    const yes = await confirm({ title: `Bring back version ${version}?`, message: 'It becomes the newest version. The one in use now stays in this history.', confirmLabel: 'Bring back' });
    if (yes && await act(() => promptAction(org.slug, prompt.id, 'restore', { version }), `Version ${version} is back.`)) reload();
  };
  return (
    // The version in the address reads the list again after a change.
    <Loaded<{ items: PromptVersion[] }> path={`${promptPath(org.slug, prompt.id, '/versions')}?v=${prompt.version}`}>
      {({ items }) => (
        <Stack spacing={1.5}>
          {items.map((v, i) => <VersionCard key={v.version} v={v} older={items[i + 1]} canEdit={prompt.canEdit} onRestore={() => void restore(v)} />)}
        </Stack>
      )}
    </Loaded>
  );
}

/* --------------------------------------------------------------- analytics */

const ACTION: Record<string, string> = { view: 'Viewed', copy: 'Copied', open: 'Opened in an AI app', 'share-view': 'Viewed through a public link', 'share-copy': 'Copied from a public link' };

function Counts({ title, first, rows, name }: Readonly<{ title: string; first: string; rows: Count[]; name: (key: string) => string }>) {
  return (
    <Card title={title}>
      <Rows label={title} rows={rows} id={(r) => r.key} empty="Nothing in this period." cols={[{ head: first, cell: (r) => name(r.key) }, { head: 'Times', num: true, cell: (r) => count(r.count) }]} />
    </Card>
  );
}

export function PromptUse({ prompt }: PromptTab) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const [days, setDays] = useState(30);
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ justifyContent: 'flex-end' }}><RangePicker value={days} onChange={setDays} /></Stack>
      <Loaded<PromptAnalytics> path={promptDays(org.slug, prompt.id, days, '/analytics')}>
        {(a) => (
          <>
            <Figures>
              <Stat label="Times used" value={count(a.total)} />
              <Stat label="People" value={count(a.people)} />
            </Figures>
            <Card title="Per day">
              {a.total === 0 ? <Empty>Nobody used this prompt in this period.</Empty> : (
                <DayBars label="Uses per day" bars={a.daily.map((d) => ({ key: d.date, text: `${d.date}: ${count(d.count)}`, parts: [{ value: d.count, color: 'primary.main' }] }))} />
              )}
            </Card>
            <Columns>
              <Counts title="What people did" first="Action" rows={a.byAction} name={(k) => ACTION[k] ?? k} />
              <Counts title="Where it was opened" first="AI app" rows={a.byTarget} name={appName} />
            </Columns>
            {admin && <Counts title="Who used it" first="Person" rows={a.byPerson} name={(k) => k} />}
          </>
        )}
      </Loaded>
    </Stack>
  );
}

/* ------------------------------------------------------------------- share */

const LINK: Record<Share['status'], { label: string; tone: Tone }> = {
  active: { label: 'Open', tone: 'good' }, used: { label: 'Used', tone: 'neutral' }, expired: { label: 'Run out', tone: 'neutral' }, revoked: { label: 'Closed', tone: 'bad' },
};
const FOR_DAYS: Array<[number, string]> = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [0, 'Until it is closed']];

function ShareLinks({ prompt, items, reload }: PromptTab & Readonly<{ items: Share[] }>) {
  const { org } = usePortal();
  const act = useAct();
  const confirm = useConfirm();
  const [days, setDays] = useState(30);
  const [made, setMade] = useState<string | null>(null);
  const share = () => act(async () => {
    setMade((await promptAction<Share>(org.slug, prompt.id, 'share', { days })).url!);
    reload();
  }, 'The public link is ready.');
  const close = async (s: Share) => {
    const yes = await confirm({ title: 'Close this link?', message: 'Whoever has it can no longer see the prompt. This cannot be undone; make a new link instead.', confirmLabel: 'Close the link', destructive: true });
    if (yes && await act(() => closeShare(org.slug, s.id), 'The link is closed.')) reload();
  };
  return (
    <>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <TextField select label="The link works for" value={days} onChange={(e) => setDays(Number(e.target.value))} sx={{ minWidth: 180 }}>
          {FOR_DAYS.map(([d, label]) => <MenuItem key={d} value={d}>{label}</MenuItem>)}
        </TextField>
        <Button variant="contained" disabled={prompt.archived} onClick={() => void share()}>Make a public link</Button>
      </Stack>
      {made && (
        <Alert severity="success" action={<Button color="inherit" onClick={() => void act(() => navigator.clipboard.writeText(made), 'Link copied.')}>Copy link</Button>}>
          <Box component="span" sx={{ overflowWrap: 'anywhere' }}>{`Copy it now, it is shown only once: ${made}`}</Box>
        </Alert>
      )}
      <Rows
        label="Public links" rows={items} id={(s) => s.id} empty="No public links yet."
        cols={[
          { head: 'Made', cell: (s) => `${when(s.createdAt)} · ${s.createdBy}` },
          { head: 'Works until', cell: (s) => (s.expiresAt ? when(s.expiresAt) : 'It is closed') },
          { head: 'State', cell: (s) => <StatusChip label={LINK[s.status].label} tone={LINK[s.status].tone} /> },
          { head: 'Opened', num: true, cell: (s) => count(s.uses) },
          { head: '', num: true, cell: (s) => s.status === 'active' && <Button color="inherit" onClick={() => void close(s)}>Close</Button> },
        ]}
      />
    </>
  );
}

export function PromptShare({ prompt }: PromptTab) {
  const { org } = usePortal();
  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">Anyone with the link sees the title, the description and the text, without signing in. Who wrote it and how it is used stay private.</Typography>
      <Loaded<{ items: Share[] }> path={sharesPath(org.slug, prompt.id)}>
        {({ items }, reload) => <ShareLinks prompt={prompt} items={items} reload={reload} />}
      </Loaded>
    </Stack>
  );
}
