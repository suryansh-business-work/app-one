/**
 * The page behind an upload link (`/s/<token>`, no sign-in): who asks for files and why, what may be sent, and the
 * files on their way. It shows nothing else of the organization.
 */
import { ColorModeProvider, errorMessage, formatDateTime, FormScope, FormText, Loading, request, rules, SectionHeader, useSchemaForm, y } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { KINDS, type Kind, type UploadLink } from './api.ts';
import { DropZone, QueueList } from './QueueList.tsx';
import { useQueue } from './queue.ts';
import { shrinkOnce, type ShrinkRules } from './images.ts';
import { send, throughLink } from './sender.ts';

type Page = {
  org: { name: string; logo: string | null };
  page: { title: string; message: string | null; askName: boolean; status: UploadLink['status']; maxFiles: number; left: number; maxMb: number; kinds: Kind[]; formats: string[]; shrink: ShrinkRules; expiresAt: string };
};

/** The token of a `/s/<token>` path, or null. */
export const linkToken = (pathname: string): string | null => /^\/s\/([A-Za-z0-9_-]+)\/?$/.exec(pathname)?.[1] ?? null;

const CLOSED: Record<string, string> = {
  full: 'All the files this link takes have been sent. Thank you!',
  expired: 'This link has expired. Ask for a new one.',
  revoked: 'This link does not work any more. Ask for a new one.',
};

const SENDER = y.object({ name: rules.text().min(2, 'Enter your name.'), email: rules.email().required('Enter your email.') });

function Sender({ token, data }: Readonly<{ token: string; data: Page['page'] }>) {
  const form = useSchemaForm(SENDER, { defaultValues: { name: '', email: '' } });
  const { name, email } = form.watch();
  const queue = useQueue(async (chosen, options) => {
    const { file } = await shrinkOnce(chosen, data.shrink);
    return send<{ name: string }>(file, throughLink({ token, name: file.name, size: file.size, senderName: name, senderEmail: email }), options);
  });
  // A file that can go on later keeps its place.
  const taken = queue.items.filter((i) => i.status !== 'failed' || i.kept.started).length;
  const left = data.left - taken;
  const known = !data.askName || SENDER.isValidSync({ name, email });
  const [tooMany, setTooMany] = useState(false);
  const sent = queue.items.filter((i) => i.status === 'done').length;
  const all = queue.items.length > 0 && sent === queue.items.length;
  return (
    <Stack spacing={2}>
      {data.askName && (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <FormScope value={form}>
            <FormText name="name" label="Your name" autoComplete="name" required />
            <FormText name="email" label="Your email" type="email" autoComplete="email" required />
          </FormScope>
        </Stack>
      )}
      <DropZone
        disabled={!known || left < 1}
        hint={known
          ? `${KINDS.filter((k) => data.kinds.includes(k.value)).map((k) => k.many).join(', ')} up to ${data.maxMb} MB each (${data.formats.join(', ').toUpperCase()}). ${Math.max(left, 0)} of ${data.maxFiles} files left.`
          : 'Enter your name and email first.'}
        onFiles={(files) => {
          setTooMany(files.length > left);
          queue.add(files.slice(0, left));
        }}
      />
      {tooMany && <Alert severity="warning">Not every file was added: this link takes {data.maxFiles} in all.</Alert>}
      <QueueList items={queue.items} onRetry={queue.retry} onRemove={queue.remove} done={() => null} />
      {all && <Alert severity="success">Thank you! {sent === 1 ? 'Your file was' : `Your ${sent} files were`} sent. You may close this page.</Alert>}
    </Stack>
  );
}

export function PublicUploadPage({ token }: Readonly<{ token: string }>) {
  const [data, setData] = useState<Page | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    request<Page>(`/api/t/${encodeURIComponent(token)}`).then(setData, (e: unknown) => setProblem(errorMessage(e)));
  }, [token]);
  const page = data?.page;
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, sm: 6 }, px: 2 }}>
      <Paper variant="outlined" component="main" sx={{ maxWidth: 720, mx: 'auto', p: { xs: 2, sm: 4 } }}>
        {problem && <Alert severity="error">{problem}</Alert>}
        {!data && !problem && <Loading />}
        {data && page && (
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Avatar src={data.org.logo ?? undefined} alt={data.org.name} variant="rounded">{data.org.name.slice(0, 1).toUpperCase()}</Avatar>
              <Typography variant="subtitle1" component="p">{data.org.name}</Typography>
            </Stack>
            <SectionHeader title={page.title} description={`Works until ${formatDateTime(page.expiresAt)}`} />
            {page.message && <Typography sx={{ whiteSpace: 'pre-wrap' }}>{page.message}</Typography>}
            {page.status === 'active' ? <Sender token={token} data={page} /> : <Alert severity="info">{CLOSED[page.status]}</Alert>}
          </Stack>
        )}
      </Paper>
    </Box>
  );
}

/** The page with the DashApp theme (light or dark, as the visitor's system prefers). */
export function PublicUpload({ token }: Readonly<{ token: string }>) {
  return (
    <ColorModeProvider>
      <PublicUploadPage token={token} />
    </ColorModeProvider>
  );
}
