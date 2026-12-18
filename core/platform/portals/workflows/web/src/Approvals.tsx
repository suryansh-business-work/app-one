import { Card, Empty, Loading, Problem, request, SectionHeader, tokens, useApi, useOrgStream, usePolling, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { at, runPage, type Question } from './api.ts';
import { Status, useAct, when } from './common.tsx';

const KINDS: Record<string, string> = { approval: 'Asks you', unsure: 'AI was not sure', allow: 'May it change this record?' };

/** A question of a run, with its answers as buttons. */
export function QuestionCard({ question: q, onAnswered }: Readonly<{ question: Question; onAnswered: () => void }>) {
  const { org } = usePortal();
  const [comment, setComment] = useState('');
  const { busy, act } = useAct();
  const answer = async (choice: string) => {
    if (await act(() => request(at(org.slug, `flow-approvals/${q.id}`), { method: 'POST', body: { choice, comment } }), 'Answered: the run goes on')) onAnswered();
  };
  const open = q.status === 'open';
  return (
    <Card title={q.title} action={open ? undefined : <Status status={q.status} />}>
      <Stack spacing={1} role="group" aria-label={q.title}>
        <Typography variant="caption" color="text.secondary">
          {`${KINDS[q.kind] ?? q.kind} · `}
          <Link component={RouterLink} to={runPage(org.slug, q.run)} color="inherit">{q.workflowName}</Link>
          {` · ${open ? `until ${when(q.expiresAt)}` : when(q.answeredAt)}`}
        </Typography>
        {q.message && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', borderLeft: 2, borderColor: tokens.border, pl: 1 }}>{q.message}</Typography>}
        {!open && q.choice && <Typography variant="body2">{`${q.by}: ${q.options.find((o) => o.key === q.choice)?.label ?? q.choice}${q.comment ? ` · ${q.comment}` : ''}`}</Typography>}
        {open && (q.mayAnswer ? (
          <>
            <TextField size="small" fullWidth multiline label="Comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
            <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
              {q.options.map((o, i) => <Button key={o.key} size="small" variant={i === 0 ? 'contained' : 'outlined'} color="inherit" disabled={busy} onClick={() => void answer(o.key)}>{o.label}</Button>)}
            </Stack>
          </>
        ) : <Typography variant="body2" color="text.secondary">{`Waiting for ${q.approvers.join(', ') || 'an owner or admin'}.`}</Typography>)}
      </Stack>
    </Card>
  );
}

/** Questions runs ask people: yours to answer, and those that are closed. */
export function Approvals({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [status, setStatus] = useState<'open' | 'closed'>('open');
  const { data, error, reload } = useApi<{ items: Question[] }>(at(org.slug, `flow-approvals?status=${status}`));
  useOrgStream({ 'workflows.approval': reload }, { onResync: reload });
  usePolling(reload, { intervalMs: 30_000 });
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Runs that stopped to ask a person. They go on as soon as you answer."
        actions={(
          <ToggleButtonGroup size="small" exclusive value={status} onChange={(_, next: 'open' | 'closed' | null) => setStatus(next ?? status)} aria-label="Which questions">
            <ToggleButton value="open">Open</ToggleButton>
            <ToggleButton value="closed">Closed</ToggleButton>
          </ToggleButtonGroup>
        )}
      />
      {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : data.items.length === 0
        ? <Empty>{status === 'open' ? 'Nothing waits for an answer.' : 'No closed questions yet.'}</Empty>
        : data.items.map((q) => <QuestionCard key={q.id} question={q} onAnswered={reload} />)}
    </Stack>
  );
}
