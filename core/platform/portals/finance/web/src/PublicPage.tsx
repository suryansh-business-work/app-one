/**
 * Finance's page without sign-in (`/s/<token>`): the invoice, receipt or payment statement an email links to, to read,
 * print or download. An expired or closed link says so.
 */
import { ApiError, ColorModeProvider, downloadBlob, Loading, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import type { PaperData } from './billing.ts';
import { PaperView } from './Paper.tsx';

type Answer = { org: { name: string }; page: { paper: PaperData; pdf: string | null; logo: string | null } };

/** The token a path opens, or null for the portal itself. */
export const publicToken = (pathname: string): string | null => /^\/s\/([A-Za-z0-9_-]+)\/?$/.exec(pathname)?.[1] ?? null;

function closedText(error: Error): string {
  if (!(error instanceof ApiError) || error.status >= 500) return 'This page could not be opened. Please try again in a moment.';
  return (error.body as { status?: string } | null)?.status === 'expired' ? 'This link has expired. Ask the sender for a new one.' : 'This link is not valid. Ask the sender for a new one.';
}

function Document({ token }: Readonly<{ token: string }>) {
  const loaded = useApi<Answer>(`/api/t/${encodeURIComponent(token)}`);
  if (loaded.error) return <Alert severity="info">{closedText(loaded.error)}</Alert>;
  if (!loaded.data) return <Loading />;
  const { paper, pdf, logo } = loaded.data.page;
  const save = (file: string) => downloadBlob(new Blob([Uint8Array.from(atob(file), (c) => c.charCodeAt(0))], { type: 'application/pdf' }), `${paper.number.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf`);
  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', '@media print': { display: 'none' } }}>
        {pdf && <Button variant="contained" color="inherit" onClick={() => save(pdf)}>Download PDF</Button>}
        <Button color="inherit" onClick={() => window.print()}>Print</Button>
      </Stack>
      <PaperView paper={paper} logo={logo} />
    </Stack>
  );
}

export function PublicPage({ token }: Readonly<{ token: string }>) {
  return (
    <ColorModeProvider>
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, sm: 6 }, px: 2 }}>
        <Paper variant="outlined" component="main" sx={{ maxWidth: 840, mx: 'auto', p: { xs: 2, sm: 4 } }}><Document token={token} /></Paper>
      </Box>
    </ColorModeProvider>
  );
}
