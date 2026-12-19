/** Pieces the Intel pages share: address parameters, times, choices, the state of the AI and the record drawer. */
import {
  DetailDrawer, errorMessage, formatDateTime, KeyValues, Loading, notifyError, notifySuccess, Problem, ScrollBox, sectionPath, useApi, usePortal,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useCallback, useState, type ReactNode } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { recordPath, type Ai, type AiState, type KnownRecord, type RecordAt } from './api.ts';

/** One search parameter of the page's URL (`?chat=…`), kept in the address so it can be shared. */
export function useParam(name: string): [string, (value: string) => void] {
  const [params, setParams] = useSearchParams();
  const set = useCallback((next: string) => {
    setParams((current) => {
      const copy = new URLSearchParams(current);
      if (next) copy.set(name, next);
      else copy.delete(name);
      return copy;
    });
  }, [name, setParams]);
  return [params.get(name) ?? '', set];
}

/** Runs one change at a time, says when it failed, and says `done` when it worked. Resolves with whether it did. */
export function useAct(): { busy: boolean; act: (change: () => Promise<unknown>, done?: string) => Promise<boolean> } {
  const [busy, setBusy] = useState(false);
  const act = useCallback(async (change: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await change();
      if (done) notifySuccess(done);
      return true;
    } catch (e) {
      notifyError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, act };
}

/** A time of the API (milliseconds) as text; a dash when there is none. */
export const when = (ms: number | null | undefined): string => (ms ? formatDateTime(new Date(ms).toISOString()) : '—');
export const count = (n: number, one: string, many: string): string => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** A table named `label` with a heading for each of `head`; `children` are its rows. */
export function ListTable({ label, head, children, footer }: Readonly<{ label: string; head: string[]; children: ReactNode; footer?: ReactNode }>) {
  return (
    <TableContainer component={Paper} variant="outlined">
      <ScrollBox label={label}>
        <Table size="small" aria-label={label}>
          <TableHead><TableRow>{head.map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
          <TableBody>{children}</TableBody>
        </Table>
      </ScrollBox>
      {footer}
    </TableContainer>
  );
}

export type Option = { value: string; label: string };
export const DEPTHS: Option[] = [{ value: 'quick', label: 'Quick' }, { value: 'thorough', label: 'Thorough' }];

/** A select over `options`, with an "All" choice when `all` is given. */
export function SelectField({ label, value, onChange, options, all, width }: Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly Option[];
  all?: string;
  width?: number;
}>) {
  return (
    <TextField select size="small" label={label} value={value} onChange={(e) => onChange(e.target.value)} sx={{ minWidth: width }}>
      {all && <MenuItem value="">{all}</MenuItem>}
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}

/** Several of `options`; nothing chosen means all of them. */
export function PickMany({ label, value, onChange, options, none }: Readonly<{
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  options: readonly Option[];
  /** Shown while nothing is chosen ("All sources"). */
  none: string;
}>) {
  const name = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  return (
    <TextField
      select size="small" label={label} value={value} sx={{ minWidth: 160, maxWidth: 320 }}
      onChange={(e) => onChange(e.target.value as unknown as string[])}
      slotProps={{
        inputLabel: { shrink: true },
        select: { multiple: true, displayEmpty: true, renderValue: (picked) => (picked as string[]).map(name).join(', ') || none },
      }}
    >
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}

// What the AI's last answer said about its state, and what to do about it.
const AI_TEXT: Record<Exclude<AiState, 'ok'>, string> = {
  unknown: 'Answers need an AI provider, connected in Integrations. Intel finds out with the first question whether it works; search works without it.',
  connect: 'No AI is connected, so questions get no written answer yet. Search works. To get answers, connect an AI provider in Integrations.',
  off: 'The AI is switched off for this organization. Search works; an owner or admin can switch it on again in the settings.',
  limit: 'The AI limit of this organization is reached. Search works; answers come back when the limit starts again.',
  offline: 'The AI cannot be reached: this portal runs without events. Search works.',
  slow: 'The AI took too long the last time. Search works; try a quick question.',
  failed: 'The AI could not answer the last time. Search works.',
};

export const aiText = (ai: Ai): string => {
  if (ai.state === 'ok') return 'The AI answers.';
  return ai.state === 'failed' && ai.message ? `${AI_TEXT.failed} It said: ${ai.message}` : AI_TEXT[ai.state];
};

/** Says what is missing before the AI can answer; nothing when it works. */
export function AiNotice({ ai, manager, integrationsUrl }: Readonly<{ ai: Ai; manager: boolean; integrationsUrl: string }>) {
  const { org } = usePortal();
  if (ai.state === 'ok') return null;
  const connect = manager && (ai.state === 'connect' || ai.state === 'unknown');
  return (
    <Alert
      severity={ai.state === 'unknown' ? 'info' : 'warning'}
      action={connect && <Button color="inherit" size="small" href={`${integrationsUrl}/o/${encodeURIComponent(org.slug)}/connections`}>Open Integrations</Button>}
    >
      {aiText(ai)}{!manager && ai.state === 'connect' ? ' Ask an owner or admin of your organization.' : ''}
    </Alert>
  );
}

/** One record exactly as Intel knows it: the text an answer may quote, with the way to the record itself. */
export function RecordDrawer({ at, onClose }: Readonly<{ at: RecordAt | null; onClose: () => void }>) {
  const { org } = usePortal();
  const { data: last, error, loading, reload } = useApi<KnownRecord>(at && recordPath(org.slug, at));
  // While another record loads, nothing of the one before is shown.
  const data = loading || error ? null : last;
  let body: ReactNode = null;
  if (loading) body = <Loading />;
  else if (error) body = <Problem error={error} retry={reload} />;
  else if (data) {
    body = (
      <>
        {data.flagged && <Alert severity="warning" sx={{ mb: 1.5 }}>The text of this record reads like orders to an AI. Intel treats it as data only.</Alert>}
        <KeyValues columns={1} items={data.fields.map((f): [string, ReactNode] => [f.label, <span key={f.label} style={{ whiteSpace: 'pre-wrap' }}>{f.text}</span>])} />
      </>
    );
  }
  const library = data?.portal === 'intel' && data.module === 'notes';
  return (
    <DetailDrawer
      open={at !== null} onClose={onClose} title={at?.title ?? ''}
      subtitle={data ? `${data.portalName} · ${data.kind} · changed ${when(data.at)}` : undefined}
      footer={data && (library
        ? <Button component={RouterLink} to={`${sectionPath(org.slug, 'library')}?note=${encodeURIComponent(data.record)}`}>Open in the library</Button>
        : data.url && <Button href={data.url} target="_blank" rel="noreferrer">Open in {data.portalName}</Button>)}
    >
      {body}
    </DetailDrawer>
  );
}
