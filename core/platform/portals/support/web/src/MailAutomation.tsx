/**
 * Mail automation: the support mailboxes and what happens to an email that arrives in one. Each mailbox opens a
 * ticket (or a problem report) and answers the sender with its reply, which must carry the ticket reference.
 * Owners and admins change the rule in three steps: the mailbox, the reply (with a preview), the reply time.
 */
import { canManage, Card, check, formatDateTime, FormDialog, moduleApi, request, SectionHeader, useApi, usePortal, Wizard, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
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
import { listPath, num, previewMail, saveMailRule, str } from './api.ts';
import { Chip, Empty, Loading, Problem, SelectField } from './common.tsx';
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

  if (editing) {
    return (
      <RuleWizard
        mailbox={editing}
        onDone={() => {
          setEditing(null);
          list.reload();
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
      <Card>
        {list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : list.loading && !list.data ? <Loading /> : (list.data?.items.length ?? 0) === 0 ? (
          <Empty>No support mailboxes yet.</Empty>
        ) : (
          <Table size="small" aria-label="Mailboxes">
            <TableHead>
              <TableRow>
                <TableCell>Mailbox</TableCell>
                <TableCell>Opens</TableCell>
                <TableCell>Reply time</TableCell>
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
                  <TableCell><Chip value={m.values.active === false ? 'closed' : 'active'} /></TableCell>
                  <TableCell>{str(m.values.lastReceivedAt) ? formatDateTime(str(m.values.lastReceivedAt)) : 'None yet'}</TableCell>
                  <TableCell align="right">{manager && <Button size="small" onClick={() => setEditing(m)}>Change rule</Button>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {adding && <AddMailbox onClose={() => setAdding(false)} onDone={() => { setAdding(false); list.reload(); }} />}
    </Stack>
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
  const [aiEnabled, setAiEnabled] = useState(v.aiEnabled === true);
  const [replyTemplate, setReplyTemplate] = useState(str(v.replyTemplate));
  const [slaMinHours, setMin] = useState(String(num(v.slaMinHours) ?? 24));
  const [slaMaxHours, setMax] = useState(String(num(v.slaMaxHours) ?? 48));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<string | null>(null);
  const [previewProblem, setPreviewProblem] = useState<string | null>(null);

  const showPreview = async () => {
    setPreviewProblem(null);
    try {
      const made = await previewMail(org.slug, { mailbox: str(v.mailbox), replyTemplate, slaMinHours: Number(slaMinHours) || 24, slaMaxHours: Number(slaMaxHours) || 48 });
      setPreview(made.text);
    } catch (error) {
      setPreviewProblem(error instanceof Error ? error.message : 'Something went wrong');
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
              replyTemplate: replyTemplate.trim(), aiEnabled, ticketType, active,
              slaMinHours: Number(slaMinHours), slaMaxHours: Number(slaMaxHours), version: mailbox.version,
            });
          } catch (error) {
            if (error instanceof Error && 'fields' in error) setErrors((error as { fields: Record<string, string> }).fields);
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
                <Box><Button size="small" onClick={() => void showPreview()}>Preview</Button></Box>
                {previewProblem && <Alert severity="error">{previewProblem}</Alert>}
                {preview !== null && (
                  <Paper variant="outlined" sx={{ p: 1.5 }} aria-label="Preview">
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{preview}</Typography>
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
