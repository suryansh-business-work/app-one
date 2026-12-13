/**
 * Broadcasts: one message to every lead of a type and stage, by email, SMS or WhatsApp. A draft shows who would
 * get it (and who is skipped: do-not-contact, no address, the same address twice) before it is queued; queued
 * messages are sent by the Communications portal and their status comes back to Broadcast messages.
 */
import { check, formatDateTime, FormDialog, listQuery, moduleApi, request, SectionHeader, StatusChip, useApi, usePortal, withQuery, type PortalRecord, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { cancelBroadcast, previewBroadcast, queueBroadcast, stagesPath, str, type BroadcastPreview, type StagesAnswer } from './api.ts';
import { Empty, Loading, Problem, useLeadTypes } from './common.tsx';
import { broadcastSchema } from './schemas.ts';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  queued: { label: 'Queued', tone: 'info' },
  cancelled: { label: 'Cancelled', tone: 'bad' },
};
const CHANNELS: Record<string, string> = { email: 'Email', sms: 'SMS', whatsapp: 'WhatsApp' };
export const SKIPPED: Record<string, string> = { 'do-not-contact': 'Do not contact', 'no-address': 'No address for this channel', 'same-address': 'Same address as another lead' };

type List = { items: PortalRecord[]; total: number };

export function Broadcasts({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const list = useApi<List>(withQuery(moduleApi(org.slug, 'broadcasts'), listQuery({ sort: { field: 'updatedAt', dir: 'desc' }, pageSize: 50 })));
  const [creating, setCreating] = useState(false);
  const [preview, setPreview] = useState<{ b: PortalRecord; p: BroadcastPreview } | null>(null);
  const [notice, setNotice] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);

  const run = async (fn: () => Promise<string>) => {
    setNotice(null);
    try {
      setNotice({ severity: 'success', text: await fn() });
      list.reload();
    } catch (e) {
      setNotice({ severity: 'error', text: e instanceof Error ? e.message : 'Something went wrong' });
    }
  };

  const items = list.data?.items ?? [];
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Send one message to many leads. Leads marked do-not-contact are always skipped." actions={<Button variant="contained" color="inherit" onClick={() => setCreating(true)}>New broadcast</Button>} />
      {notice && <Alert severity={notice.severity} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      {list.error && !list.data && <Problem error={list.error} retry={list.reload} />}
      {list.loading && !list.data && <Loading />}
      {list.data && items.length === 0 && <Empty>No broadcasts yet.</Empty>}
      {items.length > 0 && (
        <Table size="small" aria-label="Broadcasts">
          <TableHead>
            <TableRow>
              <TableCell>Broadcast</TableCell>
              <TableCell>Channel</TableCell>
              <TableCell>Status</TableCell>
              <TableCell align="right">Recipients</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.map((b) => {
              const s = STATUS[str(b.values.status)] ?? { label: str(b.values.status), tone: 'neutral' as Tone };
              return (
                <TableRow key={b.id}>
                  <TableCell>
                    <Typography variant="body2">{str(b.values.name)}</Typography>
                    {str(b.values.queuedAt) && <Typography variant="caption" color="text.secondary">Queued {formatDateTime(str(b.values.queuedAt))}</Typography>}
                  </TableCell>
                  <TableCell>{CHANNELS[str(b.values.channel)] ?? str(b.values.channel)}</TableCell>
                  <TableCell><StatusChip label={s.label} tone={s.tone} /></TableCell>
                  <TableCell align="right">{typeof b.values.total === 'number' ? b.values.total : '—'}</TableCell>
                  <TableCell align="right">
                    <Stack direction="row" sx={{ gap: 1, justifyContent: 'flex-end' }}>
                      {b.values.status === 'draft' && (
                        <Button size="small" variant="outlined" color="inherit" onClick={() => void previewBroadcast(org.slug, b.id).then((p) => setPreview({ b, p })).catch((e: unknown) => setNotice({ severity: 'error', text: e instanceof Error ? e.message : 'Preview failed' }))}>
                          Preview
                        </Button>
                      )}
                      {(b.values.status === 'draft' || b.values.status === 'queued') && (
                        <Button size="small" color="inherit" onClick={() => void run(async () => `Cancelled. ${(await cancelBroadcast(org.slug, b.id)).stopped} queued messages stopped.`)}>Cancel</Button>
                      )}
                    </Stack>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {preview && (
        <FormDialog
          title={`Send “${str(preview.b.values.name)}”?`}
          description={`${preview.p.eligible} of ${preview.p.matched} matching leads get this message.`}
          submitLabel={`Queue ${preview.p.eligible} messages`}
          busyLabel="Queueing…"
          disabled={preview.p.eligible === 0}
          maxWidth="md"
          onClose={() => setPreview(null)}
          onSubmit={async () => {
            const done = await queueBroadcast(org.slug, preview.b.id);
            setPreview(null);
            setNotice({ severity: 'success', text: `Queued ${done.queued} messages.` });
            list.reload();
          }}
        >
          {Object.entries(preview.p.skipped).map(([k, n]) => <Typography key={k} variant="body2">Skipped — {SKIPPED[k] ?? k}: {n}</Typography>)}
          {preview.p.samples.length === 0 ? <Empty>Nobody would get this message. Change who it is for.</Empty> : preview.p.samples.map((s) => (
            <Box key={s.to} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }}>
              <Typography variant="caption" color="text.secondary">To {s.to}</Typography>
              {s.subject && <Typography variant="subtitle2">{s.subject}</Typography>}
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{s.body}</Typography>
            </Box>
          ))}
        </FormDialog>
      )}
      {creating && <NewBroadcast onClose={() => setCreating(false)} onDone={() => { setCreating(false); list.reload(); }} />}
    </Stack>
  );
}

const EMPTY = { name: '', channel: 'email' as 'email' | 'sms' | 'whatsapp', template: '', subject: '', message: '', audienceType: 'any', audienceStage: '' };

export function NewBroadcast({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const templates = useApi<List>(withQuery(moduleApi(org.slug, 'email-templates'), listQuery({ pageSize: 100 })));
  const stages = useApi<StagesAnswer>(stagesPath(org.slug));
  const types = useLeadTypes();
  const [draft, setDraft] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  return (
    <FormDialog
      title="New broadcast"
      description="Saved as a draft. Preview it to see who gets it, then queue it."
      submitLabel="Save draft"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const c = check(broadcastSchema, draft);
        if (!c.ok) return { fields: c.errors };
        setErrors({});
        const v = c.value;
        const values = {
          name: v.name.trim(), channel: v.channel, template: v.template || null, subject: v.subject.trim() || null, message: v.message.trim() || null,
          audienceType: v.audienceType || 'any', audienceStage: v.audienceStage || null, status: 'draft',
        };
        await request(moduleApi(org.slug, 'broadcasts'), { method: 'POST', body: { values } });
        onDone();
      }}
    >
      <TextField size="small" label="Name" value={draft.name} onChange={set('name')} error={Boolean(errors.name)} helperText={errors.name} />
      <TextField select size="small" label="Channel" value={draft.channel} onChange={set('channel')}>
        {Object.entries(CHANNELS).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
      </TextField>
      <TextField select size="small" label="Template (optional)" value={draft.template} onChange={set('template')}>
        <MenuItem value="">No template</MenuItem>
        {(templates.data?.items ?? []).filter((t) => t.values.active !== false).map((t) => <MenuItem key={t.id} value={t.id}>{str(t.values.name)}</MenuItem>)}
      </TextField>
      <TextField size="small" label="Subject" value={draft.subject} onChange={set('subject')} error={Boolean(errors.subject)} helperText={errors.subject ?? 'Placeholders like {{first_name}} are filled per lead.'} />
      <TextField size="small" label="Message" multiline minRows={4} value={draft.message} onChange={set('message')} error={Boolean(errors.message)} helperText={errors.message} />
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <TextField select size="small" label="Lead type" value={draft.audienceType} onChange={set('audienceType')} sx={{ minWidth: 180 }}>
          <MenuItem value="any">Any type</MenuItem>
          {types.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Stage" value={draft.audienceStage} onChange={set('audienceStage')} sx={{ minWidth: 180 }}>
          <MenuItem value="">Any stage</MenuItem>
          {(stages.data?.stages ?? []).map((s) => <MenuItem key={s.key} value={s.key}>{s.name}</MenuItem>)}
        </TextField>
      </Stack>
    </FormDialog>
  );
}

