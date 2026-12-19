/**
 * One message in the side panel: its steps from created to read, what a failure means and what to do about it, a way
 * to queue it again or to cancel it while it waits, who else got it, the values it was filled with, and the email (as it looks, or its HTML to copy) or the WhatsApp
 * bubble.
 */
import { errorMessage, formatDateTime, formatMoney, HtmlPreview, KeyValues, notifyError, notifySuccess, useApi, useConfirm, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { str, varsOf } from './api.ts';
import { duration, Loading, Problem } from './common.tsx';
import { useWhatsappTemplate } from './whatsapp.ts';
import { cancelMessages, deliveryPath, retryMessages, type Delivery, type Step } from './deskApi.ts';
import { buttonsOf, fillText, WhatsappBubble } from './WhatsappBubble.tsx';

const DOT: Record<string, string> = { failed: 'error.main', skipped: 'warning.main', held: 'warning.main', retrying: 'warning.main', scheduled: 'info.main', cancelled: 'text.disabled' };
/** What still waits here and can be cancelled (outbox.rs STOPPABLE). */
const WAITING = ['draft', 'scheduled', 'queued', 'sending', 'held'];
const COPIES: Array<[string, string]> = [['cc', 'Copy to'], ['bcc', 'Hidden copy to'], ['replyTo', 'Answers go to']];

export function Timeline({ steps }: Readonly<{ steps: Step[] }>) {
  return (
    <Box component="ol" aria-label="Timeline" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {steps.map((s, i) => (
        <Box component="li" key={s.state} sx={{ display: 'grid', gridTemplateColumns: '16px 1fr', gap: 1 }}>
          <Stack sx={{ alignItems: 'center' }}>
            <Box sx={{ width: 10, height: 10, borderRadius: '50%', mt: 0.6, flexShrink: 0, bgcolor: DOT[s.state] ?? 'success.main' }} />
            {i < steps.length - 1 && <Box sx={{ width: 2, flexGrow: 1, bgcolor: 'divider' }} />}
          </Stack>
          <Box sx={{ pb: 1.25, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{s.label}</Typography>
            {s.at && <Typography variant="caption" color="text.secondary" component="div">{formatDateTime(s.at)}</Typography>}
            {s.detail && <Typography variant="caption" color="text.secondary" component="div" sx={{ overflowWrap: 'anywhere' }}>{s.detail}</Typography>}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/** The email as it looks, or its HTML with a copy button. */
export function EmailBody({ html }: Readonly<{ html: string }>) {
  const [view, setView] = useState<'look' | 'code'>('look');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(html);
      notifySuccess('HTML copied.');
    } catch {
      notifyError('This browser did not allow copying. Select the text and copy it.');
    }
  };
  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center', mb: 1 }}>
        <Tabs value={view} onChange={(_, v: 'look' | 'code') => setView(v)} aria-label="Email" sx={{ flexGrow: 1 }}>
          <Tab value="look" label="Email" />
          <Tab value="code" label="HTML" />
        </Tabs>
        <Button size="small" onClick={() => void copy()}>Copy HTML</Button>
      </Stack>
      {view === 'look' ? (
        <HtmlPreview html={html} title="Email preview" height={360} />
      ) : (
        <Box component="pre" aria-label="HTML" sx={{ m: 0, p: 1.25, borderRadius: 1, bgcolor: 'action.hover', fontSize: '0.8125rem', maxHeight: 360, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{html}</Box>
      )}
    </Box>
  );
}

/** The message as the person saw it: the template's text with this message's values, or just the values. */
function Bubble({ name, body, vars }: Readonly<{ name: string; body: string; vars: Record<string, string> }>) {
  const t = useWhatsappTemplate(name);
  if (!t) return <WhatsappBubble body={body} />;
  return (
    <WhatsappBubble
      body={fillText(str(t.values.body), vars)} footer={str(t.values.footerNote)} buttons={buttonsOf(t.values.buttons)}
      header={{ kind: str(t.values.header) || 'none', text: str(t.values.headerText), url: str(t.values.mediaUrl) }}
    />
  );
}

export function MessageDetail({ record, onChanged }: Readonly<{ record: PortalRecord; onChanged: () => void }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<Delivery>(deliveryPath(org.slug, record.id));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const vars = Object.entries(varsOf(record.values.variables));
  const body = str(record.values.body);
  const cost = record.values.cost;
  const confirm = useConfirm();
  const copies = COPIES.filter(([k]) => str(record.values[k])).map(([k, l]): [string, string] => [l, str(record.values[k])]);
  const change = async (ask: typeof retryMessages | typeof cancelMessages, wanted: string, said: string) => {
    setBusy(true);
    setProblem(null);
    try {
      const { items } = await ask(org.slug, [record.id]);
      const done = items[0]!;
      if (done.status === wanted) {
        notifySuccess(said);
        onChanged();
      } else {
        setProblem(done.reason);
      }
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const retry = () => change(retryMessages, 'queued', 'Queued again; Integrations sends it now.');
  const cancel = async () => {
    const sure = await confirm({ title: 'Cancel this message?', message: 'It does not go out. You can queue it again later.', destructive: true, confirmLabel: 'Cancel message', cancelLabel: 'Keep it' });
    if (sure) await change(cancelMessages, 'cancelled', 'Cancelled. It does not go out.');
  };
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  const stopped = data.timeline.some((s) => ['failed', 'skipped', 'held', 'cancelled'].includes(s.state));
  return (
    <Stack spacing={2}>
      {data.failure && (
        <Alert severity={data.timeline.some((s) => s.state === 'failed') ? 'error' : 'warning'}>
          <AlertTitle>{data.failure.title}</AlertTitle>
          {data.failure.advice}
        </Alert>
      )}
      {stopped && (
        <Box>
          <Button variant="outlined" onClick={() => void retry()} disabled={busy || data.retryBlock !== null}>{busy ? 'Queuing…' : 'Queue again'}</Button>
          {data.retryBlock && <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>{data.retryBlock}</Typography>}
        </Box>
      )}
      {WAITING.includes(str(data.message.values.status)) && (
        <Box><Button variant="outlined" color="error" onClick={() => void cancel()} disabled={busy}>Cancel message</Button></Box>
      )}
      {problem && <Alert severity="error">{problem}</Alert>}
      <Timeline steps={data.timeline} />
      {data.hidden && <Alert severity="info"><AlertTitle>{data.hidden}</AlertTitle>Nobody can read its text here. It is erased as soon as the message is handed to the provider, and the message cannot be sent again.</Alert>}
      {typeof data.tookMs === 'number' && <Typography variant="body2">Went out {data.tookMs < 1000 ? 'in less than a second' : `after ${duration(data.tookMs / 1000)}`}</Typography>}
      {typeof cost === 'number' && <Typography variant="body2">Cost: {formatMoney(cost)}</Typography>}
      {copies.length > 0 && <KeyValues items={copies} />}
      {vars.length > 0 && (
        <Box>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ fontWeight: 600, mb: 0.5 }}>Variables</Typography>
          <KeyValues items={vars} />
        </Box>
      )}
      {body && record.values.channel === 'email' && <EmailBody html={body} />}
      {body && record.values.channel === 'whatsapp' && <Bubble name={str(record.values.template)} body={body} vars={varsOf(record.values.variables)} />}
    </Stack>
  );
}
