/** The social inbox: comments and messages from the connected accounts, by view, with replies and triage. */
import { check, formatDateTime, FormDialog, listQuery, moduleApi, SectionHeader, StatusChip, useApi, usePortal, withQuery, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { inboxSummaryPath, replyTo, str, updateRecord, type InboxCounts, type Page } from './api.ts';
import { Empty, Loading, networkName, Problem, Status } from './common.tsx';
import { REPLY_LIMITS, replySchema } from './schemas.ts';

type View = 'open' | 'flagged' | 'unassigned' | 'mine' | 'all';

export function inView(item: PortalRecord, view: View, me: string): boolean {
  const v = item.values;
  const open = v.status === 'open';
  switch (view) {
    case 'open': return open;
    case 'flagged': return open && v.flagged === true;
    case 'unassigned': return open && !str(v.assignee);
    case 'mine': return open && str(v.assignee).toLowerCase() === me.toLowerCase();
    default: return true;
  }
}

const SENTIMENT: Record<string, ['good' | 'neutral' | 'bad', string]> = { positive: ['good', 'Positive'], neutral: ['neutral', 'Neutral'], negative: ['bad', 'Negative'] };

export function Inbox({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const me = session.user.email;
  const [view, setView] = useState<View>('open');
  const counts = useApi<InboxCounts>(inboxSummaryPath(org.slug));
  const items = useApi<Page>(withQuery(moduleApi(org.slug, 'inbox'), listQuery({ filters: view === 'all' ? {} : { status: 'open' }, pageSize: 100, sort: { field: 'receivedAt', dir: 'desc' } })));
  const [replying, setReplying] = useState<PortalRecord | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const reload = () => {
    items.reload();
    counts.reload();
  };
  const change = async (item: PortalRecord, values: Record<string, unknown>) => {
    try {
      await updateRecord(org.slug, 'inbox', item, values);
      reload();
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  const c = counts.data;
  const shown = (items.data?.items ?? []).filter((i) => inView(i, view, me));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Comments, replies and messages on your social accounts. Reply, assign or close them here." />
      <Tabs value={view} onChange={(_, v: View) => setView(v)} aria-label="Inbox views" variant="scrollable">
        <Tab value="open" label={`Open${c ? ` (${c.open})` : ''}`} />
        <Tab value="flagged" label={`Flagged${c ? ` (${c.flagged})` : ''}`} />
        <Tab value="unassigned" label={`Unassigned${c ? ` (${c.unassigned})` : ''}`} />
        <Tab value="mine" label={`Mine${c ? ` (${c.mine})` : ''}`} />
        <Tab value="all" label="All" />
      </Tabs>
      {problem && <Alert severity="error" onClose={() => setProblem(null)}>{problem}</Alert>}
      {items.loading && !items.data && <Loading />}
      {items.error && !items.data && <Problem error={items.error} retry={items.reload} />}
      {items.data && shown.length === 0 && <Empty>Nothing here. New comments arrive with each sync.</Empty>}
      {shown.map((i) => {
        const v = i.values;
        const sentiment = SENTIMENT[str(v.sentiment)];
        return (
          <Paper key={i.id} variant="outlined" sx={{ p: 2 }}>
            <Stack spacing={1}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{str(v.author) || str(v.authorHandle) || 'Someone'}</Typography>
                <Typography variant="caption" color="text.secondary">{networkName(v.network)}{str(v.receivedAt) ? ` · ${formatDateTime(str(v.receivedAt))}` : ''}</Typography>
                <Status value={v.status} />
                {sentiment && <StatusChip label={sentiment[1]} tone={sentiment[0]} />}
                {v.flagged === true && <StatusChip label={`Flagged${str(v.flagReason) ? `: ${str(v.flagReason)}` : ''}`} tone="warn" />}
              </Stack>
              <Typography variant="body1">{str(v.message)}</Typography>
              {str(v.postText) && <Typography variant="caption" color="text.secondary">On: {str(v.postText)}</Typography>}
              {str(v.reply) && <Typography variant="body2" color="text.secondary">Replied{str(v.repliedBy) ? ` by ${str(v.repliedBy)}` : ''}: {str(v.reply)}</Typography>}
              <Stack direction="row" spacing={1}>
                {v.status !== 'spam' && <Button size="small" variant="contained" onClick={() => setReplying(i)}>Reply</Button>}
                {str(v.assignee).toLowerCase() !== me.toLowerCase() && <Button size="small" onClick={() => change(i, { assignee: me })}>Assign to me</Button>}
                {v.status === 'open' && <Button size="small" onClick={() => change(i, { status: 'done' })}>Mark done</Button>}
                {v.status === 'open' && <Button size="small" color="inherit" onClick={() => change(i, { status: 'spam' })}>Spam</Button>}
              </Stack>
            </Stack>
          </Paper>
        );
      })}
      {replying && (
        <ReplyDialog
          item={replying}
          onClose={() => setReplying(null)}
          onDone={() => {
            setReplying(null);
            reload();
          }}
        />
      )}
    </Stack>
  );
}

export function ReplyDialog({ item, onClose, onDone }: Readonly<{ item: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const network = str(item.values.network);
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const max = REPLY_LIMITS[network]?.[0] ?? 2200;

  return (
    <FormDialog
      title="Reply"
      description={str(item.values.message)}
      submitLabel="Send reply"
      busyLabel="Sending…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(replySchema(network), text);
        if (!checked.ok) return { fields: { text: checked.errors._ ?? 'Write the reply first.' } };
        setErrors({});
        await replyTo(org.slug, item.id, checked.value);
        onDone();
      }}
    >
      <TextField label="Your reply" value={text} onChange={(e) => setText(e.target.value)} error={Boolean(errors.text)} helperText={errors.text ?? `${text.trim().length} / ${max}`} size="small" fullWidth multiline minRows={3} />
    </FormDialog>
  );
}
