/** Claims of my team: yes, or no with a reason. Nobody decides on their own. */
import {
  type BulkAction, DataTable, formatDate, FormDialog, FormText, msg, notifySuccess, rules, t, tn, UrlTabs, useApi, usePortal, useSchemaForm, y,
  type DataColumn,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { api, decideClaim, type Choice, type Claim } from './api.ts';
import { claimWork, ClaimStatus, Frame, hours, Loaded, MINUTE, useFresh } from './common.tsx';

type Asked = { claim: Claim; approve: boolean };
const YES = y.object({ note: rules.text(500) });
const NO = y.object({ note: rules.text(500).required(msg('Say why')).min(3) });

const nameOf = (c: Claim) => c.name || c.person;

function Decide({ asked, onClose, onDone }: Readonly<{ asked: Asked; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const { claim, approve } = asked;
  const form = useSchemaForm(approve ? YES : NO, {
    defaultValues: { note: '' },
    onSubmit: async ({ note }) => {
      await decideClaim(org.slug, claim.id, approve, note);
      notifySuccess(approve ? t('Approved. The time counts now.') : t('Declined. The person hears your reason.'));
      onDone();
    },
  });
  return (
    <FormDialog
      title={approve ? t('Approve this claim?') : t('Decline this claim?')} submitLabel={approve ? t('Approve') : t('Decline')} busyLabel={t('Sending…')} danger={!approve} form={form} onClose={onClose}
      description={t('{{name}}, {{day}}, {{time}}: {{note}}', { name: nameOf(claim), day: formatDate(claim.day), time: hours(claim.minutes * MINUTE), note: claim.note })}
    >
      <FormText name="note" label={approve ? t('Note') : t('Why not?')} hint={approve ? t('Optional') : undefined} required={!approve} multiline minRows={2} />
    </FormDialog>
  );
}

function ClaimsTable({ claims, reasons, waiting, onChanged }: Readonly<{ claims: Claim[]; reasons: Choice[]; waiting: boolean; onChanged: () => void }>) {
  const { org, session } = usePortal();
  const [asked, setAsked] = useState<Asked | null>(null);
  const mine = (c: Claim) => c.person === session.user.email;
  const columns: DataColumn<Claim>[] = [
    { field: 'name', header: t('Person'), value: nameOf, hideable: false, minWidth: 140 },
    { field: 'day', header: t('Day'), type: 'date' },
    { field: 'from', header: t('From') },
    { field: 'minutes', header: t('Time'), type: 'number', align: 'right', render: (c) => hours(c.minutes * MINUTE) },
    { field: 'reason', header: t('Reason'), type: 'enum', options: reasons },
    { field: 'projectName', header: t('Worked on'), value: claimWork, minWidth: 120 },
    { field: 'note', header: t('What they did'), minWidth: 200 },
    { field: 'status', header: t('Status'), render: (c) => <ClaimStatus value={c.status} />, hidden: waiting },
    { field: 'decisionNote', header: t('Answer'), hidden: waiting },
    { field: 'decidedBy', header: t('Decided by'), hidden: true },
    ...(waiting ? [{
      field: 'actions', header: t('Decide'), type: 'actions' as const,
      render: (c: Claim) => (mine(c) ? <Typography variant="caption">{t('Somebody else decides on your own claims.')}</Typography> : (
        <Stack direction="row" spacing={1}>
          <Button size="small" variant="outlined" color="inherit" aria-label={t('Approve the claim of {{name}}', { name: nameOf(c) })} onClick={() => setAsked({ claim: c, approve: true })}>{t('Approve')}</Button>
          <Button size="small" color="error" aria-label={t('Decline the claim of {{name}}', { name: nameOf(c) })} onClick={() => setAsked({ claim: c, approve: false })}>{t('Decline')}</Button>
        </Stack>
      )),
    }] : []),
  ];
  const approveAll: BulkAction<Claim> = {
    id: 'approve', label: t('Approve'), scopes: ['rows'], confirm: (count) => tn(count, 'Approve {{count}} claim?', 'Approve {{count}} claims?'),
    run: async (chosen) => {
      const others = (chosen as { rows: Claim[] }).rows.filter((c) => !mine(c));
      for (const c of others) await decideClaim(org.slug, c.id, true, '');
      notifySuccess(tn(others.length, '{{count}} claim approved.', '{{count}} claims approved.'));
      onChanged();
    },
  };
  return (
    <>
      <DataTable
        tableId={waiting ? 'tracker-claims' : 'tracker-claims-decided'} ariaLabel={t('Claims')} columns={columns} rows={claims} getRowId={(c) => c.id} rowLabel={nameOf}
        defaultSort={{ field: 'day', dir: 'desc' }} bulkActions={waiting ? [approveAll] : undefined}
        emptyText={waiting ? t('Nothing waits for you.') : t('No claims were decided yet.')}
      />
      {asked && <Decide asked={asked} onClose={() => setAsked(null)} onDone={() => { setAsked(null); onChanged(); }} />}
    </>
  );
}

function Queue() {
  const { org } = usePortal();
  const state = useApi<{ claims: Claim[]; reasons: Choice[] }>(api(org.slug, 'team/claims'));
  useFresh(['tracker'], state.reload);
  return (
    <Loaded state={state}>{({ claims, reasons }) => {
      const waiting = claims.filter((c) => c.status === 'pending');
      return (
        <UrlTabs label={t('Claims')} items={[
          { value: 'waiting', label: t('Waiting'), count: waiting.length || null, content: <ClaimsTable key="waiting" waiting claims={waiting} reasons={reasons} onChanged={state.reload} /> },
          { value: 'decided', label: t('Decided'), content: <ClaimsTable key="decided" waiting={false} claims={claims.filter((c) => c.status !== 'pending')} reasons={reasons} onChanged={state.reload} /> },
        ]} />
      );
    }}</Loaded>
  );
}

export function Approvals({ title }: Readonly<{ title: string }>) {
  return <Frame title={title} need="lead" description={t('Time away from the computer your team claims. It counts as soon as you approve it.')}>{() => <Queue />}</Frame>;
}
