/**
 * Writing a message by hand: an email, an SMS or a WhatsApp message, typed or from a template (the organization's own,
 * or one the WhatsApp provider approved), now or at a set time. "Check and preview" asks the server who gets it, what
 * is wrong and what it looks like; only a checked message can be sent.
 */
import { ApiError, Card, errorMessage, formatDateTime, formatMoney, notifySuccess, SectionHeader, sectionPath, useConfirm, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { categoryLabel, count, Loading, Problem } from './common.tsx';
import { checkMessage, sendMessage, type Channel, type ComposeCheck } from './deskApi.ts';
import { bodyOf, emptyDraft, MessageFields, Preview, useSources, type Draft, type Texts } from './MessageFields.tsx';

const LOGS: Record<Channel, string> = { email: 'email-logs', whatsapp: 'whatsapp-logs', sms: 'messages' };

const statusWord: Record<string, string> = { queued: 'on the way', scheduled: 'scheduled', held: 'on hold', skipped: 'skipped', failed: 'failed' };
/** What became of the messages just written ("2 on the way · 1 skipped"). */
export const sentLine = (counts: Record<string, number>) => Object.entries(counts).map(([s, n]) => `${count(n)} ${statusWord[s] ?? s}`).join(' · ');

export const people = (n: number) => `${count(n)} ${n === 1 ? 'person' : 'people'}`;

function Result({ result, channel }: Readonly<{ result: ComposeCheck; channel: Channel }>) {
  const left = result.optedOut.length;
  return (
    <Stack spacing={1.5}>
      {!result.ready && <Alert severity="error">Not ready yet. What is wrong is written under the fields.</Alert>}
      {result.ready && (
        <Alert severity={result.reach ? 'success' : 'warning'}>
          {result.reach ? `Ready for ${people(result.reach)}` : 'Nobody would get this'}
          {result.sendAt && `, on ${formatDateTime(result.sendAt)}`}
        </Alert>
      )}
      {result.warnings.map((w) => <Alert key={w} severity="warning">{w}</Alert>)}
      <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
        Sent as {categoryLabel(result.category)}
        {result.cost !== null && ` · Costs about ${formatMoney(result.cost)}`}
        {result.room !== null && ` · ${count(result.room)} more fit in the daily limit`}
        {result.duplicates > 0 && ` · ${count(result.duplicates)} written twice, sent once`}
      </Typography>
      {left > 0 && <Alert severity="info">{people(left)} opted out and will not get it: {result.optedOut.slice(0, 5).join(', ')}{left > 5 && ` and ${count(left - 5)} more`}</Alert>}
      <Preview channel={channel} look={result.preview} />
    </Stack>
  );
}

export function Compose({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [params] = useSearchParams();
  const asked = params.get('approved');
  const [draft, setDraft] = useState<Draft>(() => ({ ...emptyDraft(), ...(asked && { channel: 'whatsapp', start: `approved:${asked}` }) }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<ComposeCheck | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sources = useSources(org.slug, draft);
  const { channel, texts } = draft;
  const email = channel === 'email';
  const body = () => bodyOf(draft, sources);

  /** A change makes the last check worthless. */
  const change = (next: Draft) => {
    setResult(null);
    setProblem(null);
    setDraft(next);
  };
  const set = (key: keyof Texts) => (e: { target: { value: string } }) => change({ ...draft, texts: { ...texts, [key]: e.target.value } });
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const check = () => run(async () => {
    const r = await checkMessage(org.slug, body());
    setErrors(r.errors);
    setResult(r);
  });
  const send = async (r: ComposeCheck) => {
    const when = r.sendAt ? `It goes out on ${formatDateTime(r.sendAt)}. You can cancel it before that.` : 'It goes out now and cannot be taken back.';
    const sure = await confirm({ title: `Send to ${people(r.reach)}?`, message: when, confirmLabel: r.sendAt ? 'Schedule' : 'Send' });
    if (!sure) return;
    await run(async () => {
      const { counts } = await sendMessage(org.slug, body());
      notifySuccess(`${sentLine(counts)}.`);
      setErrors({});
      change({ ...emptyDraft(), channel });
    });
  };

  const field = (key: keyof Texts, label: string, help = '', more: object = {}) => (
    <TextField size="small" fullWidth label={label} value={texts[key]} onChange={set(key)} error={!!errors[key]} helperText={errors[key] ?? help} {...more} />
  );

  if (sources.error) return <Problem error={sources.error} retry={sources.retry} />;
  if (!sources.ready) return <Loading />;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="Everyone gets a message of their own, so nobody sees who else got it. Opt-outs and sending rules always hold."
        actions={<Button component={RouterLink} to={sectionPath(org.slug, LOGS[channel])}>See what was sent</Button>}
      />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 2, alignItems: 'start' }}>
        <Card title="Message">
          <Stack spacing={2}>
            <MessageFields draft={draft} onChange={change} sources={sources} errors={errors} onPick={() => setErrors({})} copies>
              {field('to', 'To', email ? 'Addresses, separated by commas or lines; at most 200.' : 'Numbers with their country code, separated by commas or lines; at most 200.', { multiline: true, maxRows: 6 })}
            </MessageFields>
            {field('sendAt', 'Send at (optional)', 'Leave it empty to send now.', { type: 'datetime-local', slotProps: { inputLabel: { shrink: true } } })}
            {problem && <Alert severity="error">{problem}</Alert>}
            <Button variant={result?.ready ? 'outlined' : 'contained'} onClick={() => void check()} disabled={busy} sx={{ alignSelf: 'flex-start' }}>{busy ? 'One moment…' : 'Check and preview'}</Button>
          </Stack>
        </Card>
        <Card title="Preview">
          {result ? (
            <Stack spacing={2}>
              <Result result={result} channel={channel} />
              {result.ready && result.reach > 0 && (
                <Button variant="contained" onClick={() => void send(result)} disabled={busy} sx={{ alignSelf: 'flex-start' }}>
                  {result.sendAt ? 'Schedule for' : 'Send to'} {people(result.reach)}
                </Button>
              )}
            </Stack>
          ) : (
            <Typography variant="body2" color="text.secondary">
              Check the message to see who gets it, what it costs and what it looks like. Templates are under <Link component={RouterLink} to={sectionPath(org.slug, email ? 'email-templates' : 'templates')}>templates</Link>.
            </Typography>
          )}
        </Card>
      </Box>
    </Stack>
  );
}
