/** Approvals: what waits for a decision, deciding it (managers), and every approval so far. */
import { canManage, Card, check, formatDate, FormDialog, KeyValues, listQuery, moduleApi, ModuleSection, sectionPath, SectionHeader, Stat, useApi, usePortal, withQuery, type PortalRecord } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { approvalsSummaryPath, decide, str, type ApprovalSummary, type Page } from './api.ts';
import { Empty, Loading, Problem, Status, useModule } from './common.tsx';
import { decisionSchema } from './schemas.ts';

const KINDS: Record<string, string> = { post: 'Post', campaign: 'Campaign', content: 'Content', banner: 'Banner', coupon: 'Coupon', other: 'Other' };

export function Approvals({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const module = useModule('approvals');
  const summary = useApi<ApprovalSummary>(approvalsSummaryPath(org.slug));
  const pending = useApi<Page>(withQuery(moduleApi(org.slug, 'approvals'), listQuery({ filters: { status: 'pending' }, pageSize: 50 })));
  const [deciding, setDeciding] = useState<PortalRecord | null>(null);
  const [reload, setReload] = useState(0);
  const manager = canManage(session, org);

  const s = summary.data;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Posts and other work that needs a yes before it goes out." />
      {s && (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(4, 1fr)' } }}>
          <Stat label="Awaiting approval" value={s.awaiting} />
          <Stat label="Running now" value={s.runningNow} hint="Posts being published" />
          <Stat label="Failed this week" value={s.failedThisWeek} hint="Automation runs that failed" />
          <Stat label="Time to decide" value={s.medianDecisionHours === null ? '—' : `${s.medianDecisionHours} h`} hint="Median, request to decision" />
        </Box>
      )}
      {pending.loading && !pending.data && <Loading />}
      {pending.error && !pending.data && <Problem error={pending.error} retry={pending.reload} />}
      {pending.data && pending.data.items.length === 0 && (
        <Empty>Nothing to approve. Items appear here when an editor submits or an agent policy requires a check.</Empty>
      )}
      {pending.data?.items.map((a) => {
        const v = a.values;
        return (
          <Card key={a.id} title={str(v.title)} action={<Status value={v.status} />}>
            <Stack spacing={1}>
              <KeyValues
                columns={3}
                items={[
                  ['Kind', KINDS[str(v.kind)] ?? str(v.kind)],
                  ['Asked by', str(v.requestedBy)],
                  ['Reviewer', str(v.reviewer) || 'Any manager'],
                  ['Due', str(v.dueDate) ? formatDate(str(v.dueDate)) : null],
                ]}
              />
              {str(v.details) && <Typography variant="body2">{str(v.details)}</Typography>}
              <Stack direction="row" spacing={1}>
                {manager && <Button variant="contained" size="small" onClick={() => setDeciding(a)}>Decide</Button>}
                {str(v.campaign) && <Button component={Link} to={`${sectionPath(org.slug, 'campaigns')}?campaign=${str(v.campaign)}`} size="small">Open the campaign</Button>}
              </Stack>
            </Stack>
          </Card>
        );
      })}
      <ModuleSection key={reload} module={module} title="All approvals" />
      {deciding && (
        <DecisionDialog
          approval={deciding}
          onClose={() => setDeciding(null)}
          onDone={() => {
            setDeciding(null);
            pending.reload();
            summary.reload();
            setReload((n) => n + 1);
          }}
        />
      )}
    </Stack>
  );
}

export function DecisionDialog({ approval, onClose, onDone }: Readonly<{ approval: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [decision, setDecision] = useState('approved');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const labels: Record<string, string> = { approved: 'Approve', 'changes-requested': 'Request changes', rejected: 'Reject' };

  return (
    <FormDialog
      title="Decide"
      description={`${approval.values.kind === 'campaign' ? 'Approving launches the campaign.' : 'Approve to let it continue.'} Reject it or ask for changes to stop it, and say why in the note.`}
      submitLabel={labels[decision]!}
      busyLabel="Saving…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(decisionSchema, { decision, note });
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await decide(org.slug, approval.id, checked.value.decision, checked.value.note);
        onDone();
      }}
    >
      <Typography variant="body2">{str(approval.values.title)}</Typography>
      <RadioGroup value={decision} onChange={(e) => setDecision(e.target.value)} aria-label="Decision">
        {Object.entries(labels).map(([value, label]) => <FormControlLabel key={value} value={value} control={<Radio />} label={label} />)}
      </RadioGroup>
      <TextField label="Note" value={note} onChange={(e) => setNote(e.target.value)} error={Boolean(errors.note)} helperText={errors.note} size="small" fullWidth multiline minRows={2} />
    </FormDialog>
  );
}
