/** The page behind a public link to a prompt (`/s/<token>`, no sign-in): the prompt, ready to copy or to open in an AI app. */
import { ColorModeProvider, errorMessage, request, StatusChip, ToastHost } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { count, Loading } from './common.tsx';
import { PromptText, UsePrompt } from './promptParts.tsx';

type Shared = {
  org: { name: string; logo: string | null };
  page: { title: string; description: string; category: string; model: string; variables: string[]; tokens: number; prompt: string };
};

/** The token of a `/s/<token>` path, or null. */
export function promptToken(pathname: string): string | null {
  return /^\/s\/([A-Za-z0-9_-]+)\/?$/.exec(pathname)?.[1] ?? null;
}

function Content({ data, path }: Readonly<{ data: Shared; path: string }>) {
  const { org, page } = data;
  const used = (_: string, target: string) => void request(path, { method: 'POST', body: { target } }).catch(() => undefined);
  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
        {org.logo && <Avatar src={org.logo} alt="" variant="rounded" />}
        <Typography variant="body2" color="text.secondary">{`A prompt shared by ${org.name}`}</Typography>
      </Stack>
      <Typography variant="h1" component="h1" sx={{ overflowWrap: 'anywhere' }}>{page.title}</Typography>
      {page.description && <Typography variant="body2">{page.description}</Typography>}
      <Stack direction="row" sx={{ gap: 0.75, flexWrap: 'wrap' }}>
        {page.model && <StatusChip label={`Best with ${page.model}`} />}
        <StatusChip label={`About ${count(page.tokens)} tokens`} />
        {page.variables.map((v) => <StatusChip key={v} label={`Fill in ${v}`} tone="info" />)}
      </Stack>
      <UsePrompt text={page.prompt} onUse={used} />
      <PromptText text={page.prompt} />
    </Stack>
  );
}

export function PublicPromptPage({ token }: Readonly<{ token: string }>) {
  const path = `/api/t/${encodeURIComponent(token)}`;
  const [data, setData] = useState<Shared | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    request<Shared>(path).then((d) => { if (live) setData(d); }, (e: unknown) => { if (live) setProblem(errorMessage(e)); });
    return () => { live = false; };
  }, [path]);
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, sm: 6 }, px: 2 }}>
      <Paper variant="outlined" component="main" sx={{ maxWidth: 760, mx: 'auto', p: { xs: 2, sm: 4 } }}>
        {problem && <Alert severity="error">{problem}</Alert>}
        {data && <Content data={data} path={path} />}
        {!problem && !data && <Loading />}
      </Paper>
    </Box>
  );
}

export function PublicPrompt({ token }: Readonly<{ token: string }>) {
  return <ColorModeProvider><PublicPromptPage token={token} /><ToastHost /></ColorModeProvider>;
}
