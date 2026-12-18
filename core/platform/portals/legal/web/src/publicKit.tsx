/** What every page without sign-in shares: whose page it is, why it did not open, and sending a form. */
import { ApiError, errorMessage, KeyValues, request } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { str } from './api.ts';
import { WordingView } from './wording.tsx';

export type PublicOrg = { name: string; logo: string | null };

/** A page of the organization, with its name and logo above it. */
export function PublicShell({ org, home, children }: Readonly<{ org: PublicOrg | null; home?: string; children: ReactNode }>) {
  const name = org && (home ? <Link href={home} color="inherit" underline="hover">{org.name}</Link> : org.name);
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', color: 'text.primary', px: 2, py: { xs: 2, sm: 5 }, '@media print': { p: 0 } }}>
      <Stack spacing={2} sx={{ maxWidth: 800, mx: 'auto' }}>
        {org && (
          <Stack component="header" direction="row" sx={{ gap: 1.5, alignItems: 'center' }}>
            {org.logo && <Box component="img" src={org.logo} alt="" sx={{ height: 36, maxWidth: 160, objectFit: 'contain' }} />}
            <Typography variant="subtitle1" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{name}</Typography>
          </Stack>
        )}
        <Paper component="main" variant="outlined" sx={{ p: { xs: 2, sm: 4 }, '@media print': { border: 0 } }}>{children}</Paper>
      </Stack>
    </Box>
  );
}

/** Why a page did not open, in words for somebody who only has the link. */
export function NotOpen({ error }: Readonly<{ error: Error }>) {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 404) return <Alert severity="info">This page is not available.</Alert>;
  if (status === 410) {
    const expired = str(((error as ApiError).body as { status?: unknown } | null)?.status) === 'expired';
    return <Alert severity="info">{expired ? 'The time to answer is over.' : 'This link no longer works.'} Ask whoever sent it for a new one.</Alert>;
  }
  return <Alert severity="error">This page could not be opened. Try again in a moment.</Alert>;
}

export type PublicPaper = {
  kind: 'documents' | 'contracts' | 'policies';
  title: string; number: string; facts: Array<[string, string]>; content: string;
  file: { name: string; size: number } | null;
  fingerprint: string; signatures: Array<{ name: string; designation: string; signedAt: string | null }>; signedAt: string | null;
};

/** The title, the facts and the wording of what somebody reads. */
export function PaperText({ paper, children }: Readonly<{ paper: Pick<PublicPaper, 'title' | 'number' | 'facts' | 'content'>; children?: ReactNode }>) {
  const facts = [['Reference', paper.number] as [string, string], ...paper.facts].filter(([, v]) => v);
  return (
    <Stack spacing={2}>
      <Typography variant="h1">{paper.title}</Typography>
      {facts.length > 0 && <KeyValues items={facts} />}
      {children}
      {paper.content && <WordingView content={paper.content} />}
    </Stack>
  );
}

/** Sends something: whether it is on its way, what went wrong, and the fields that did. */
export function useSend<T>(path: string) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The answer, or the error of the fields and the status. */
  const send = async (body: unknown): Promise<{ answer: T } | { fields: Record<string, string>; status: number }> => {
    setBusy(true);
    setProblem(null);
    try {
      return { answer: await request<T>(path, { method: 'POST', body }) };
    } catch (e) {
      const { fields, status } = e instanceof ApiError ? e : { fields: {}, status: 0 };
      setProblem(Object.keys(fields).length > 0 ? 'Please check the fields marked above.' : errorMessage(e));
      return { fields, status };
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, setProblem, send };
}
