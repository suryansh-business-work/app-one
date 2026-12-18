/**
 * The page behind an emailed link (`/s/<token>`): somebody reads a document or contract and signs it, reads a policy
 * and accepts it, or says no and why. The link of a signed copy shows the copy and its PDF.
 */
import { formatDate, formatDateTime, Loading, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import type { SignMethod } from './api.ts';
import { NotOpen, PaperText, PublicShell, useSend, type PublicOrg, type PublicPaper } from './publicKit.tsx';
import { dataUrl, SignatureFields, useSignature } from './signature.tsx';

type Asked = {
  paper: PublicPaper; name: string; email: string; designation: string; message: string; from: string;
  status: string; closedAt: string | null; expiresAt: string; methods: SignMethod[];
};
type Opened = { kind: 'sign'; org: PublicOrg; page: Asked } | { kind: 'signed-copy'; org: PublicOrg; page: { paper: PublicPaper } };
type Done = { status: string; closedAt: string | null };

const WHAT: Record<PublicPaper['kind'], string> = { documents: 'document', contracts: 'contract', policies: 'policy' };

function Downloads({ token, paper }: Readonly<{ token: string; paper: PublicPaper }>) {
  const at = `/api/signing/${encodeURIComponent(token)}`;
  return (
    <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', '@media print': { display: 'none' } }}>
      {paper.file && <Button href={`${at}/file`} variant="outlined" color="inherit" sx={{ overflowWrap: 'anywhere' }}>Open the file: {paper.file.name}</Button>}
      <Button href={`${at}/pdf`} variant="outlined" color="inherit">Download PDF</Button>
      <Button color="inherit" onClick={() => window.print()}>Print</Button>
    </Stack>
  );
}

function Signatures({ paper }: Readonly<{ paper: PublicPaper }>) {
  const signed = paper.signatures.filter((s) => s.signedAt);
  if (signed.length === 0) return null;
  return (
    <Box component="section" aria-label="Signed by">
      <Typography variant="h2" sx={{ mb: 1 }}>Signed by</Typography>
      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
        {signed.map((s) => (
          <Typography component="li" variant="body2" key={`${s.name}-${s.signedAt}`}>
            {[s.name, s.designation, formatDateTime(s.signedAt as string)].filter(Boolean).join(', ')}
          </Typography>
        ))}
      </Box>
    </Box>
  );
}

/** "I agree", with the error under it. */
function Agree({ label, checked, onChange, error }: Readonly<{ label: string; checked: boolean; onChange: (on: boolean) => void; error?: string }>) {
  return (
    <Box>
      <FormControlLabel control={<Checkbox checked={checked} onChange={(e) => onChange(e.target.checked)} />} label={label} />
      {error && <FormHelperText error role="alert">{error}</FormHelperText>}
    </Box>
  );
}

/** Signs or accepts, or says no. `onStale` reloads the page when its text or its state is no longer the latest. */
function AnswerForm({ token, page, onDone, onStale }: Readonly<{ token: string; page: Asked; onDone: (done: Done) => void; onStale: () => void }>) {
  const policy = page.paper.kind === 'policies';
  const { busy, problem, setProblem, send } = useSend<Done>(`/api/signing/${encodeURIComponent(token)}`);
  const signature = useSignature(page.name, page.designation, page.methods);
  const [name, setName] = useState(page.name);
  const [agree, setAgree] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const answer = async (body: object) => {
    setErrors({});
    const sent = await send({ fingerprint: page.paper.fingerprint, ...body });
    if ('answer' in sent) {
      onDone(sent.answer);
      return;
    }
    setErrors(sent.fields);
    signature.form.setErrors(sent.fields);
    if (sent.status === 409) onStale();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (declining) {
      await answer({ action: 'decline', reason });
      return;
    }
    if (policy) {
      await answer({ action: 'sign', fullName: name, agree });
      return;
    }
    try {
      const signed = await signature.sign();
      if ('fields' in signed) return;
      await answer({ action: 'sign', ...signed.by, agree, image: await dataUrl(signed.image) });
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  const yes = policy ? 'Accept' : 'Sign';
  return (
    <Stack component="form" spacing={2} noValidate onSubmit={(e) => void submit(e)} aria-label={policy ? 'Accept this policy' : 'Sign here'} sx={{ borderTop: 1, borderColor: 'divider', pt: 2, '@media print': { display: 'none' } }}>
      <Typography variant="h2">{declining ? 'Say no' : policy ? 'Accept this policy' : 'Sign here'}</Typography>
      {declining ? (
        <TextField
          label="Why?" value={reason} onChange={(e) => setReason(e.target.value)} multiline minRows={3} fullWidth
          error={Boolean(errors.reason)} helperText={errors.reason ?? `${page.from} gets to read this.`}
        />
      ) : (
        <>
          {policy
            ? <TextField label="Your full name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={Boolean(errors.fullName)} helperText={errors.fullName} fullWidth />
            : <SignatureFields of={signature} />}
          <Agree
            label={policy ? 'I have read this policy and I accept it.' : 'I have read this and I agree to sign it electronically.'}
            checked={agree} onChange={setAgree} error={errors.agree}
          />
          <Typography variant="caption" color="text.secondary">
            The time, your internet address and your browser are kept with your answer as evidence.
          </Typography>
        </>
      )}
      {problem && <Alert severity="error">{problem}</Alert>}
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <Button type="submit" variant="contained" color={declining ? 'error' : 'primary'} disabled={busy}>{busy ? 'Sending…' : declining ? 'Send my answer' : yes}</Button>
        <Button color="inherit" disabled={busy} onClick={() => { setDeclining(!declining); setProblem(null); }}>{declining ? 'Go back' : 'I do not agree'}</Button>
      </Stack>
    </Stack>
  );
}

function closedLine(page: Asked, done: Done): { tone: 'success' | 'info'; text: string } {
  const at = done.closedAt ? ` on ${formatDateTime(done.closedAt)}` : '';
  const what = WHAT[page.paper.kind];
  if (done.status === 'signed') {
    return { tone: 'success', text: `You ${page.paper.kind === 'policies' ? 'accepted' : 'signed'} this ${what}${at}. A confirmation is on its way to ${page.email}.` };
  }
  if (done.status === 'declined') return { tone: 'info', text: `You said no to this ${what}${at}.` };
  return { tone: 'info', text: 'This can no longer be answered. Ask whoever sent it for a new link.' };
}

function ToAnswer({ token, page, onStale }: Readonly<{ token: string; page: Asked; onStale: () => void }>) {
  const [done, setDone] = useState<Done | null>(null);
  const waiting = page.status === 'sent' || page.status === 'opened';
  const over = done ?? (waiting ? null : page);
  const closed = over && closedLine(page, over);
  return (
    <Stack spacing={3}>
      {closed && <Alert severity={closed.tone}>{closed.text}</Alert>}
      {!closed && (
        <Alert severity="info" icon={false}>
          {page.from} asks you to {page.paper.kind === 'policies' ? 'read and accept' : 'read and sign'} this {WHAT[page.paper.kind]} by {formatDate(page.expiresAt.slice(0, 10))}.
          {page.message && <Box sx={{ mt: 1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{page.message}</Box>}
        </Alert>
      )}
      <PaperText paper={page.paper}><Downloads token={token} paper={page.paper} /></PaperText>
      <Signatures paper={page.paper} />
      {!closed && <AnswerForm token={token} page={page} onDone={setDone} onStale={onStale} />}
    </Stack>
  );
}

export function SignPage({ token }: Readonly<{ token: string }>) {
  const { data, error, reload } = useApi<Opened>(`/api/t/${encodeURIComponent(token)}`);
  return (
    <PublicShell org={data?.org ?? null}>
      {error && <NotOpen error={error} />}
      {!error && !data && <Loading />}
      {!error && data?.kind === 'sign' && <ToAnswer token={token} page={data.page} onStale={reload} />}
      {!error && data?.kind === 'signed-copy' && (
        <Stack spacing={3}>
          <Alert severity="success">A signed copy for you to keep.</Alert>
          <PaperText paper={data.page.paper}><Downloads token={token} paper={data.page.paper} /></PaperText>
          <Signatures paper={data.page.paper} />
        </Stack>
      )}
    </PublicShell>
  );
}
