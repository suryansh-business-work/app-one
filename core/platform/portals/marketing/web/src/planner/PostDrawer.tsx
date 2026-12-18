/** One post in full: what it still needs, its figures next to the average, the AI's opinion, approvals and tasks. */
import { Card, check, DetailDrawer, formatDateTime, FormDialog, KeyValues, PanelSection, ScoreRing, StaffPicker, useApi, useConfirm, usePortal, z, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { list, num, str } from '../api.ts';
import { Loading, networkName, Problem, Status, useRun } from '../common.tsx';
import { actOn, analysePost, byHand, checkPosts, markPosted, postPath, type Analysis, type Check, type Kept, type Planner, type PostAction, type PostDetail } from './api.ts';
import { Shown } from './Composer.tsx';
import { WEEKDAYS } from './rules.ts';

const FIGURES: Record<string, string> = { views: 'Views', likes: 'Likes', comments: 'Comments', shares: 'Shares', engagement: 'Likes, comments and shares' };
const DONE: Record<PostAction, string> = {
  publish: 'The post is on its way.', draft: 'The post is a draft again.', approval: 'Sent for approval.', copy: 'Copied as a new draft.', delete: 'Post deleted.',
};

type Props = Readonly<{
  id: string;
  planner: Planner;
  onClose: () => void;
  /** Opens the composer with this post, or with a better text for it. */
  onEdit: (post: PortalRecord, text?: string) => void;
  /** Something changed: the list has to load again. */
  onChanged: () => void;
}>;

export function PostDrawer({ id, planner, onClose, onEdit, onChanged }: Props) {
  const { org } = usePortal();
  const detail = useApi<PostDetail>(postPath(org.slug, id));
  const confirm = useConfirm();
  const [busy, run] = useRun();
  const [dialog, setDialog] = useState<'hand' | 'posted' | null>(null);
  const d = detail.data;
  const v = d?.post.values ?? {};
  const status = str(v.status);

  const changed = () => {
    detail.reload();
    onChanged();
  };
  const work = async (what: () => Promise<unknown>, done: string) => {
    await run(what, done);
    changed();
  };
  const act = async (action: PostAction) => {
    if (action === 'publish' && !(await confirm({ title: 'Publish this post now?', message: 'What is out on a network cannot be taken back from here.', confirmLabel: 'Publish now' }))) return;
    if (action === 'delete' && !(await confirm({ title: 'Delete this post?', message: status === 'published' ? 'It stays on the network; only this entry goes away.' : undefined, confirmLabel: 'Delete', destructive: true }))) return;
    if (!(await run(() => actOn(org.slug, id, action), DONE[action]))) return;
    if (action === 'delete') onClose();
    else detail.reload();
    onChanged();
  };
  const direct = planner.manager || !planner.settings.approvalRequired;
  const open = ['draft', 'scheduled', 'failed'].includes(status);
  const button = (action: PostAction, label: string, color: 'primary' | 'error' = 'primary') => <Button key={action} color={color} disabled={busy} onClick={() => void act(action)}>{label}</Button>;

  return (
    <>
      <DetailDrawer
        open
        onClose={onClose}
        width="md"
        title={str(v.title) || 'Post'}
        subtitle={d && networkName(v.network)}
        footer={d && (
          <>
            {(open || status === 'pending-approval') && <Button variant="contained" onClick={() => onEdit(d.post)}>Change</Button>}
            {open && direct && button('publish', status === 'failed' ? 'Try again' : 'Publish now')}
            {['draft', 'failed'].includes(status) && button('approval', 'Send for approval')}
            {['scheduled', 'queued', 'pending-approval'].includes(status) && button('draft', 'Back to draft')}
            {status !== 'published' && <Button onClick={() => setDialog('hand')}>Publish by hand</Button>}
            {open && <Button onClick={() => setDialog('posted')}>It is out already</Button>}
            {button('copy', 'Copy')}
            {status !== 'queued' && button('delete', 'Delete', 'error')}
          </>
        )}
      >
        {!d && (detail.error ? <Problem error={detail.error} retry={detail.reload} /> : <Loading />)}
        {d && (
          <Stack spacing={2}>
            {str(v.error) && <Alert severity="error">{str(v.error)}</Alert>}
            {status !== 'published' && Object.keys(d.problems).length > 0 && <Alert severity="warning">Before it can go out: {Object.values(d.problems).join('. ')}.</Alert>}
            <Written values={v} />
            <Figures detail={d} />
            <Quality
              kept={d.check}
              busy={busy}
              onCheck={() => void work(async () => {
                const [r] = (await checkPosts(org.slug, [id])).results;
                if (!r?.ok) throw new Error(r?.message ?? 'The post could not be checked.');
              }, 'The post was checked.')}
              onUse={open ? (text) => onEdit(d.post, text) : undefined}
            />
            {status === 'published' && <Explained kept={d.analysis} busy={busy} onAnalyse={() => void work(() => analysePost(org.slug, id), 'The results are explained.')} />}
            <People title="Approvals" items={d.approvals} line={(a) => `${str(a.values.reviewer) || 'Anyone who may approve'}${str(a.values.note) ? `: ${str(a.values.note)}` : ''}`} />
            <People title="Tasks" items={d.tasks} line={(t) => `${str(t.values.assignee)}${str(t.values.dueDate) ? `, due ${str(t.values.dueDate)}` : ''}${str(t.values.note) ? `: ${str(t.values.note)}` : ''}`} />
          </Stack>
        )}
      </DetailDrawer>
      {dialog === 'hand' && <HandDialog id={id} onClose={() => setDialog(null)} onDone={() => { setDialog(null); changed(); }} />}
      {dialog === 'posted' && <PostedDialog id={id} onClose={() => setDialog(null)} onDone={() => { setDialog(null); changed(); }} />}
    </>
  );
}

function Written({ values: v }: Readonly<{ values: PortalRecord['values'] }>) {
  const at = (k: string) => (str(v[k]) ? formatDateTime(str(v[k])) : null);
  const labels = list(v.labels);
  return (
    <Stack spacing={1.5}>
      <div><Status value={v.status} /></div>
      <Shown address={str(v.mediaUrl)} />
      <Typography variant="body1" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{str(v.text) || 'No text.'}</Typography>
      {labels.length > 0 && <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>{labels.map((l) => <Chip key={l} label={l} />)}</Stack>}
      <KeyValues items={[['Planned for', at('scheduledAt')], ['Published', at('publishedAt')], ['Link in the post', str(v.link) || null]]} />
      {str(v.postUrl) && <div><Button href={str(v.postUrl)} target="_blank" rel="noreferrer">Open it on the network</Button></div>}
    </Stack>
  );
}

/** A figure next to the average of the network's other posts. */
function Figures({ detail: { facts } }: Readonly<{ detail: PostDetail }>) {
  const known = facts.figures.filter((f) => num(f.value) !== null);
  const when = facts.weekday === null ? '' : ` Out on a ${WEEKDAYS[facts.weekday - 1]} around ${facts.hour}:00.`;
  return (
    <PanelSection title="Figures">
      <Typography variant="body2" color="text.secondary">{facts.characters} characters, {facts.hashtags} hashtags.{when}</Typography>
      {known.length > 0 && (
        <Table aria-label="Figures">
          <TableHead><TableRow><TableCell>Figure</TableCell><TableCell align="right">This post</TableCell><TableCell align="right">Average of {facts.comparedWith} others</TableCell></TableRow></TableHead>
          <TableBody>
            {known.map((f) => (
              <TableRow key={f.key}><TableCell>{FIGURES[f.key]}</TableCell><TableCell align="right">{f.value}</TableCell><TableCell align="right">{f.average ?? '—'}</TableCell></TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </PanelSection>
  );
}

const Old = ({ kept }: Readonly<{ kept: Kept<unknown> }>) => (
  <Typography variant="body2" color="text.secondary">{formatDateTime(kept.at)}, asked by {kept.by}.{kept.stale ? ' The post changed since.' : ''}</Typography>
);

function Quality({ kept, busy, onCheck, onUse }: Readonly<{ kept: Kept<Check> | null; busy: boolean; onCheck: () => void; onUse?: (text: string) => void }>) {
  const r = kept?.report;
  return (
    <Card title="Quality check" action={<Button onClick={onCheck} disabled={busy}>{r ? 'Check again' : 'Check with AI'}</Button>}>
      {!r && <Typography variant="body2" color="text.secondary">The AI reads the post against your own list and gives it a score.</Typography>}
      {r && (
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <ScoreRing score={r.score} size={56} label="Quality" />
            <Typography variant="body2">{r.summary}{r.low ? ' This is below the score you ask for.' : ''}</Typography>
          </Stack>
          <Stack component="ul" spacing={0.5} sx={{ m: 0, pl: 2.5 }}>
            {r.points.map((p) => <Typography key={p.parameter} component="li" variant="body2">{p.parameter}: {p.score} of 10. {p.reason}</Typography>)}
          </Stack>
          {r.betterText && (
            <>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}><strong>A better text:</strong> {r.betterText}</Typography>
              {onUse && <div><Button variant="outlined" onClick={() => onUse(r.betterText)}>Use this text</Button></div>}
            </>
          )}
          <Old kept={kept} />
        </Stack>
      )}
    </Card>
  );
}

function Explained({ kept, busy, onAnalyse }: Readonly<{ kept: Kept<Analysis> | null; busy: boolean; onAnalyse: () => void }>) {
  const r = kept?.report;
  const part = (title: string, items: string[]): ReactNode => items.length > 0 && (
    <div>
      <Typography variant="subtitle2" component="h3">{title}</Typography>
      <Stack component="ul" spacing={0.5} sx={{ m: 0, pl: 2.5 }}>{items.map((x) => <Typography key={x} component="li" variant="body2">{x}</Typography>)}</Stack>
    </div>
  );
  return (
    <Card title="Why it did well or not" action={<Button onClick={onAnalyse} disabled={busy}>{r ? 'Explain again' : 'Explain with AI'}</Button>}>
      {r ? (
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}><ScoreRing score={r.score} size={56} label="Result" /><Typography variant="body2">{r.summary}</Typography></Stack>
          {part('What worked', r.worked)}
          {part('What to change', r.improve)}
          {part('Try next', r.tryNext)}
          <Old kept={kept} />
        </Stack>
      ) : <Typography variant="body2" color="text.secondary">The AI compares this post with your others and says what to try next.</Typography>}
    </Card>
  );
}

function People({ title, items, line }: Readonly<{ title: string; items: PortalRecord[]; line: (r: PortalRecord) => string }>) {
  if (items.length === 0) return null;
  return (
    <PanelSection title={title}>
      <Stack spacing={1}>
        {items.map((r) => <Stack key={r.id} direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}><Status value={r.values.status} /><Typography variant="body2">{line(r)}</Typography></Stack>)}
      </Stack>
    </PanelSection>
  );
}

type DialogProps = Readonly<{ id: string; onClose: () => void; onDone: () => void }>;

function HandDialog({ id, onClose, onDone }: DialogProps) {
  const { org } = usePortal();
  const [assignee, setAssignee] = useState('');
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Publish by hand"
      description="Somebody of the team posts it on the network. The post goes back to draft, so it does not go out twice."
      submitLabel="Give the task"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        await byHand(org.slug, id, { assignee, due, note });
        onDone();
      }}
    >
      <StaffPicker label="Who publishes it" value={assignee || null} onChange={(m) => setAssignee(m?.email ?? '')} error={Boolean(errors.assignee)} helperText={errors.assignee} />
      <TextField label="Due day (optional)" type="date" value={due} onChange={(e) => setDue(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
      <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} multiline />
    </FormDialog>
  );
}

const address = z.object({ url: z.string().trim().regex(/^https?:\/\/\S+$/, 'Paste the post\'s full https:// link') });

function PostedDialog({ id, onClose, onDone }: DialogProps) {
  const { org } = usePortal();
  const [url, setUrl] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="It is out already"
      description="Paste the post's link as proof. Its tasks are done with it."
      submitLabel="Mark as published"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(address, { url });
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await markPosted(org.slug, id, checked.value.url);
        onDone();
      }}
    >
      <TextField label="Link of the post" value={url} onChange={(e) => setUrl(e.target.value)} error={Boolean(errors.url)} helperText={errors.url} placeholder="https://" />
    </FormDialog>
  );
}
