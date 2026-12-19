/**
 * Mail automation: the support mailboxes and what happens to an email that arrives in one. Each mailbox opens a
 * ticket (or a problem report) and answers the sender with its reply, which must carry the ticket reference.
 * Owners and admins change the rule in three steps: the mailbox, the reply (with a preview, worded by AI when that is
 * on), the reply time; they also keep its word rules and its incoming address (MailSorting.tsx). Below them, the latest emails with what became of each.
 */
import { ApiError, canManage, Card, check, errorMessage, formatDateTime, FormDialog, moduleApi, request, ScrollBox, SectionHeader, sectionPath, useApi, usePortal, Wizard, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { addressesPath, listPath, num, previewMail, saveMailRule, str, threadsPath, type MailSources, type MailThread } from './api.ts';
import { Chip, Empty, Loading, Problem, SelectField } from './common.tsx';
import { useLiveReload } from './live.ts';
import { IncomingAddress, rowsOf, WordRules } from './MailSorting.tsx';
import { replyTemplateSchema, slaSchema } from './schemas.ts';

const TICKET_TYPES = [
  { value: 'support', label: 'A support ticket' },
  { value: 'problem', label: 'A problem report' },
];
export const VARIABLES = ['{{sender_name}}', '{{sender_email}}', '{{ticket_no}}', '{{subject}}', '{{sla}}', '{{sla_min_hours}}', '{{sla_max_hours}}', '{{mailbox}}'];

export function MailAutomation({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const manager = canManage(session, org);
  const list = useApi<RecordPage>(listPath(org.slug, 'mailboxes', {}, '', { field: 'mailbox', dir: 'asc' }));
  const [editing, setEditing] = useState<PortalRecord | null>(null);
  const [adding, setAdding] = useState(false);
  const [sorting, setSorting] = useState<PortalRecord | null>(null);
  const [addressing, setAddressing] = useState<PortalRecord | null>(null);
  const addresses = useApi<MailSources>(addressesPath(org.slug));
  const waiting = addresses.data?.inboxes?.filter((i) => !i.taken) ?? [];
  const addressOf = (m: PortalRecord) => addresses.data?.items.find((a) => a.mailbox === m.id);

  if (editing) {
    return (
      <RuleWizard
        mailbox={editing}
        onDone={() => {
          setEditing(null);
          list.reload();
          addresses.reload();
        }}
      />
    );
  }

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Emails to these addresses open a ticket and get an answer straight away."
        actions={manager && <Button variant="contained" color="inherit" onClick={() => setAdding(true)}>Add mailbox</Button>}
      />
      {!manager && <Alert severity="info">Only owners and admins change mail automation.</Alert>}
      {manager && waiting.length > 0 && (
        <Alert severity="info">
          Integrations reads {waiting.map((i) => i.mailbox).join(', ')}, and Support takes none of those emails. To take them, add the address as a mailbox and choose the connected inbox in its rule.
        </Alert>
      )}
      <Card>
        {list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : list.loading && !list.data ? <Loading /> : !list.data?.items.length ? (
          <Empty>No support mailboxes yet.</Empty>
        ) : (
          <ScrollBox label="Mailboxes">
            <Table size="small" aria-label="Mailboxes">
              <TableHead>
                <TableRow>
                  <TableCell>Mailbox</TableCell>
                  <TableCell>Opens</TableCell>
                  <TableCell>Reply time</TableCell>
                  <TableCell>Word rules</TableCell>
                  <TableCell>Incoming address</TableCell>
                  <TableCell>State</TableCell>
                  <TableCell>Last email</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {list.data?.items.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>{str(m.values.mailbox)}{str(m.values.displayName) ? ` (${str(m.values.displayName)})` : ''}</TableCell>
                    <TableCell>{TICKET_TYPES.find((t) => t.value === m.values.ticketType)?.label ?? '—'}</TableCell>
                    <TableCell>{num(m.values.slaMinHours) ?? 24}–{num(m.values.slaMaxHours) ?? 48} hours</TableCell>
                    <TableCell>{rowsOf(m).length || 'None'}</TableCell>
                    <TableCell>{[m.values.fromInbox === true && 'Connected inbox', addressOf(m) && 'In use'].filter(Boolean).join(', ') || 'None'}</TableCell>
                    <TableCell><Chip value={m.values.active === false ? 'closed' : 'active'} /></TableCell>
                    <TableCell>
                      {str(m.values.lastReceivedAt) ? formatDateTime(str(m.values.lastReceivedAt)) : 'None yet'}
                      {str(m.values.lastError) && <Typography variant="caption" color="error" component="p">{str(m.values.lastError)}</Typography>}
                    </TableCell>
                    <TableCell align="right">
                      {manager && (
                        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
                          <Button size="small" onClick={() => setEditing(m)}>Change rule</Button>
                          {m.values.ticketType !== 'problem' && <Button size="small" onClick={() => setSorting(m)}>Word rules</Button>}
                          <Button size="small" onClick={() => setAddressing(m)}>Address</Button>
                        </Stack>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      <Threads />
      {sorting && <WordRules mailbox={sorting} onClose={() => setSorting(null)} onDone={() => { setSorting(null); list.reload(); }} />}
      {addressing && <IncomingAddress mailbox={addressing} address={addressOf(addressing)} onClose={() => setAddressing(null)} onChanged={addresses.reload} />}
      {adding && <AddMailbox onClose={() => setAdding(false)} onDone={() => { setAdding(false); list.reload(); }} />}
    </Stack>
  );
}

/** The latest emails the mailboxes took, and how each one's ticket or report stands. */
function Threads() {
  const { org } = usePortal();
  const list = useApi<{ items: MailThread[] }>(threadsPath(org.slug));
  useLiveReload(['outbox', 'tickets', 'problems'], list.reload);
  const about = (t: MailThread) => {
    const section = t.ticket ? 'tickets' : 'problems';
    const id = t.ticket ?? t.problem;
    if (!id) return t.reference ?? '—';
    const query = new URLSearchParams({ [t.ticket ? 'ticket' : 'problem']: id }).toString();
    return <Link component={RouterLink} to={`${sectionPath(org.slug, section)}?${query}`}>{t.reference ?? 'Open'}</Link>;
  };
  return (
    <Card title="Latest emails">
      {list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : !list.data ? <Loading /> : !list.data.items.length ? (
        <Empty>No emails yet.</Empty>
      ) : (
        <ScrollBox label="Latest emails">
          <Table size="small" aria-label="Latest emails">
            <TableHead>
              <TableRow>
                <TableCell>From</TableCell>
                <TableCell>Subject</TableCell>
                <TableCell>Opened</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Reply</TableCell>
                <TableCell>Arrived</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {list.data.items.map((t) => (
                <TableRow key={t.id}>
                  <TableCell>{t.fromName || t.fromEmail || '—'}</TableCell>
                  <TableCell>{t.subject ?? '—'}</TableCell>
                  <TableCell>{about(t)}</TableCell>
                  <TableCell><Chip value={t.status} /></TableCell>
                  <TableCell><Chip value={t.reply} />{t.byAi ? ' Worded by AI' : ''}</TableCell>
                  <TableCell>{formatDateTime(t.at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollBox>
      )}
    </Card>
  );
}

function AddMailbox({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [mailbox, setMailbox] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Add mailbox"
      submitLabel="Add"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailbox.trim())) return { fields: { mailbox: 'Enter a valid email' } };
        await request(moduleApi(org.slug, 'mailboxes'), { method: 'POST', body: { values: { mailbox: mailbox.trim(), displayName: displayName.trim() || null } } });
        onDone();
      }}
    >
      <TextField label="Mailbox address" value={mailbox} onChange={(e) => setMailbox(e.target.value)} size="small" error={Boolean(errors.mailbox)} helperText={errors.mailbox} />
      <TextField label="Display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} size="small" />
    </FormDialog>
  );
}

export function RuleWizard({ mailbox, onDone }: Readonly<{ mailbox: PortalRecord; onDone: () => void }>) {
  const { org } = usePortal();
  const v = mailbox.values;
  const [active, setActive] = useState(v.active !== false);
  const [ticketType, setTicketType] = useState(str(v.ticketType) || 'support');
  const [fromInbox, setFromInbox] = useState(v.fromInbox === true);
  const [aiEnabled, setAiEnabled] = useState(v.aiEnabled === true);
  const [replyTemplate, setReplyTemplate] = useState(str(v.replyTemplate));
  const [slaMinHours, setMin] = useState(String(num(v.slaMinHours) ?? 24));
  const [slaMaxHours, setMax] = useState(String(num(v.slaMaxHours) ?? 48));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{ text: string; byAi: boolean; note?: string } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewProblem, setPreviewProblem] = useState<string | null>(null);

  const showPreview = async () => {
    setPreviewProblem(null);
    setPreviewing(true);
    try {
      const made = await previewMail(org.slug, { mailbox: str(v.mailbox), replyTemplate, slaMinHours: Number(slaMinHours) || 24, slaMaxHours: Number(slaMaxHours) || 48, aiEnabled });
      setPreview(made);
    } catch (error) {
      setPreviewProblem(errorMessage(error));
    } finally {
      setPreviewing(false);
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={`Mail rule · ${str(v.mailbox)}`} description="What happens when an email arrives in this mailbox." />
      <Wizard
        submitLabel="Save rule"
        onCancel={onDone}
        onSubmit={async () => {
          try {
            await saveMailRule(org.slug, mailbox.id, {
              replyTemplate: replyTemplate.trim(), aiEnabled, ticketType, active, fromInbox,
              slaMinHours: Number(slaMinHours), slaMaxHours: Number(slaMaxHours), version: mailbox.version,
            });
          } catch (error) {
            if (error instanceof ApiError) setErrors(error.fields);
            throw error;
          }
          onDone();
        }}
        steps={[
          {
            label: 'Mailbox',
            content: (
              <Stack spacing={1.5}>
                <FormControlLabel control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} />} label="Answer new emails automatically" />
                <FormControlLabel control={<Switch checked={fromInbox} onChange={(e) => setFromInbox(e.target.checked)} slotProps={{ input: { 'aria-describedby': 'from-inbox' } }} />} label="Take the emails of the connected inbox" />
                <Typography id="from-inbox" variant="body2" color="text.secondary">
                  Connect {str(v.mailbox)} in Integrations (Gmail or Microsoft 365) with Read incoming email on. Every new email then opens or answers a ticket. Newsletters, automatic replies and your own emails do not.
                </Typography>
                <SelectField label="Each new email opens" value={ticketType} onChange={setTicketType} options={TICKET_TYPES} />
              </Stack>
            ),
          },
          {
            label: 'Reply',
            validate: () => {
              const checked = check(replyTemplateSchema, { replyTemplate });
              setErrors(checked.errors);
              return checked.ok;
            },
            content: (
              <Stack spacing={1.5}>
                <TextField label="Reply message" value={replyTemplate} onChange={(e) => setReplyTemplate(e.target.value)} multiline minRows={6} size="small" error={Boolean(errors.replyTemplate)} helperText={errors.replyTemplate ?? `You can use ${VARIABLES.join(' ')}`} />
                <FormControlLabel control={<Switch checked={aiEnabled} onChange={(e) => setAiEnabled(e.target.checked)} />} label="Let AI word the reply (falls back to this message)" />
                <Box><Button size="small" disabled={previewing} onClick={() => void showPreview()}>{previewing ? 'Writing…' : 'Preview'}</Button></Box>
                {previewProblem && <Alert severity="error">{previewProblem}</Alert>}
                {preview?.note && <Alert severity="warning">{preview.note}</Alert>}
                {preview !== null && (
                  <Paper variant="outlined" sx={{ p: 1.5 }} aria-label="Preview">
                    {preview.byAi && <Typography variant="caption" color="text.secondary">Worded by AI for a sample email</Typography>}
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{preview.text}</Typography>
                  </Paper>
                )}
              </Stack>
            ),
          },
          {
            label: 'Reply time',
            validate: () => {
              const checked = check(slaSchema, { slaMinHours, slaMaxHours });
              setErrors(checked.errors);
              return checked.ok;
            },
            content: (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                <TextField label="Shortest (hours)" type="number" value={slaMinHours} onChange={(e) => setMin(e.target.value)} size="small" error={Boolean(errors.slaMinHours)} helperText={errors.slaMinHours} />
                <TextField label="Longest (hours)" type="number" value={slaMaxHours} onChange={(e) => setMax(e.target.value)} size="small" error={Boolean(errors.slaMaxHours)} helperText={errors.slaMaxHours ?? 'The reply promises an answer within this time.'} />
              </Stack>
            ),
          },
        ]}
      />
    </Stack>
  );
}
