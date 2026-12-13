/**
 * Read-only tabs fed by other portals' records: Social chats (direct-message threads from Marketing's social inbox
 * matched to the lead by handle, phone, email or a marketing lead link; network, participant, last message, label;
 * open shows the messages) and Form responses (website form submissions matched by the lead's contact emails).
 */
import { Card, Empty, formatDateTime, Loading, Problem, StatusChip, useApi, usePortal, type Tone } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import {
  formResponsesPath, socialPath, socialThreadPath,
  type ChatLabel, type FormResponse, type SocialThread, type SocialThreadDetail,
} from './tabsApi.ts';

export const NETWORK_LABEL: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', threads: 'Threads', youtube: 'YouTube', linkedin: 'LinkedIn', x: 'X' };
export const CHAT_LABEL: Record<ChatLabel, { label: string; tone: Tone }> = {
  HOT_LEAD: { label: 'Hot lead', tone: 'good' },
  INTERESTED: { label: 'Interested', tone: 'info' },
  SUPPORT: { label: 'Support', tone: 'warn' },
  COMPLAINT: { label: 'Complaint', tone: 'bad' },
  GENERAL: { label: 'General', tone: 'neutral' },
  SPAM: { label: 'Spam', tone: 'neutral' },
};
const MATCH_LABEL: Record<string, string> = { HANDLE: 'handle', PHONE: 'phone', EMAIL: 'email', MARKETING_LEAD: 'marketing lead' };

function ThreadDialog({ leadId, thread, onClose }: Readonly<{ leadId: string; thread: SocialThread; onClose: () => void }>) {
  const { org } = usePortal();
  const data = useApi<SocialThreadDetail>(socialThreadPath(org.slug, leadId, thread.id));
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="chat-title">
      <DialogTitle id="chat-title">{thread.participant || thread.participantHandle} · {NETWORK_LABEL[thread.network] ?? thread.network}</DialogTitle>
      <DialogContent dividers>
        {data.loading && !data.data && <Loading />}
        {data.error && !data.data && <Problem error={data.error} retry={data.reload} />}
        {data.data && (
          <Stack spacing={1}>
            {data.data.messages.map((m) => (
              <Paper key={m.id} variant="outlined" sx={{ p: 1, alignSelf: m.fromUs ? 'flex-end' : 'flex-start', maxWidth: '85%', bgcolor: m.fromUs ? 'action.selected' : 'background.paper' }}>
                <Typography variant="caption" color="text.secondary">{m.fromUs ? `From us${m.by ? ` · ${m.by}` : ''}` : 'From them'}{m.at ? ` · ${formatDateTime(m.at)}` : ''}</Typography>
                <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{m.text}</Typography>
              </Paper>
            ))}
          </Stack>
        )}
      </DialogContent>
      <DialogActions><Button color="inherit" onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

export function SocialChatsTab({ leadId }: Readonly<{ leadId: string }>) {
  const { org } = usePortal();
  const data = useApi<{ threads: SocialThread[] }>(socialPath(org.slug, leadId));
  const [open, setOpen] = useState<SocialThread | null>(null);
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const threads = data.data!.threads;
  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">Direct messages from the social inbox that match this person’s handle, phone or email. Read only.</Typography>
      {threads.length === 0 && <Empty>No social chats match this person’s handle, phone or email.</Empty>}
      {threads.map((t) => (
        <Card key={t.id}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
            <Stack sx={{ flexGrow: 1, minWidth: 0 }} spacing={0.25}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 0.5 }}>
                <StatusChip label={NETWORK_LABEL[t.network] ?? t.network} />
                <Typography variant="subtitle2">{t.participant || t.participantHandle}</Typography>
                {t.participantHandle && <Typography variant="caption" color="text.secondary">@{t.participantHandle.replace(/^@/, '')}</Typography>}
                <StatusChip label={t.score === null ? CHAT_LABEL[t.label].label : `Score ${t.score} · ${CHAT_LABEL[t.label].label}`} tone={CHAT_LABEL[t.label].tone} />
              </Stack>
              <Typography variant="body2" color="text.secondary" noWrap>{t.lastMessage}</Typography>
              <Typography variant="caption" color="text.secondary">
                {t.messages} message{t.messages === 1 ? '' : 's'}{t.lastAt ? ` · ${formatDateTime(t.lastAt)}` : ''} · Matched on {t.matchedOn.map((m) => MATCH_LABEL[m] ?? m).join(', ')}
              </Typography>
            </Stack>
            <Button variant="outlined" color="inherit" onClick={() => setOpen(t)}>Open</Button>
          </Stack>
        </Card>
      ))}
      {open && <ThreadDialog leadId={leadId} thread={open} onClose={() => setOpen(null)} />}
    </Stack>
  );
}

export function FormResponsesTab({ leadId }: Readonly<{ leadId: string }>) {
  const { org } = usePortal();
  const data = useApi<{ responses: FormResponse[]; emails: string[] }>(formResponsesPath(org.slug, leadId));
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const { responses, emails } = data.data!;
  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">Website form responses matched by email{emails.length ? ` (${emails.join(', ')})` : ''}. Read only.</Typography>
      {emails.length === 0 && <Empty>Add an email to a contact to match form responses.</Empty>}
      {emails.length > 0 && responses.length === 0 && <Empty>No form responses match this lead’s emails.</Empty>}
      {responses.map((r) => (
        <Card key={r.id} title={r.subject || r.formType || 'Form response'} action={r.status ? <StatusChip label={r.status} /> : undefined}>
          <Stack spacing={0.5}>
            <Typography variant="caption" color="text.secondary">
              {[r.name, r.email, r.phone, r.company].filter(Boolean).join(' · ')}{r.receivedAt ? ` · ${formatDateTime(r.receivedAt)}` : ''}
            </Typography>
            {r.formType && <Typography variant="caption" color="text.secondary">Form: {r.formType}</Typography>}
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{r.message}</Typography>
            {r.pageUrl && <Link href={r.pageUrl} target="_blank" rel="noopener noreferrer" variant="caption">{r.pageUrl}</Link>}
          </Stack>
        </Card>
      ))}
    </Stack>
  );
}
