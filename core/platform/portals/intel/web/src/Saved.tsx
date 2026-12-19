/** The answers a person kept. Each is checked again when it is read: one that quotes a lost record is not shown. */
import { Empty, Loading, Problem, SectionHeader, sectionPath, useApi, useDebounced, usePortal } from '@dashapp/platform-ui';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Answer } from './Answer.tsx';
import { savedPath, type Message, type RecordAt } from './api.ts';
import { RecordDrawer } from './common.tsx';

export function Saved({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [q, setQ] = useState('');
  const [record, setRecord] = useState<RecordAt | null>(null);
  const saved = useApi<Message[]>(savedPath(org.slug, useDebounced(q, 300)));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Answers you kept. Only you see them." />
      <TextField size="small" type="search" label="Search saved answers" value={q} onChange={(e) => setQ(e.target.value)} sx={{ maxWidth: 360 }} />
      {saved.error && <Problem error={saved.error} retry={saved.reload} />}
      {!saved.data && saved.loading && <Loading />}
      {saved.data?.length === 0 && <Empty>{q ? 'No saved answer fits.' : 'Nothing saved yet. Press Save under an answer to keep it here.'}</Empty>}
      {saved.data?.map((m) => (
        <Paper key={m.id} variant="outlined" sx={{ p: 1.5 }}>
          <Answer message={m} mayAsk={false} onChange={saved.reload} onOpen={setRecord} />
          <Link component={RouterLink} variant="body2" to={`${sectionPath(org.slug, 'overview')}?chat=${encodeURIComponent(m.chat)}`}>Open the chat</Link>
        </Paper>
      ))}
      <RecordDrawer at={record} onClose={() => setRecord(null)} />
    </Stack>
  );
}
