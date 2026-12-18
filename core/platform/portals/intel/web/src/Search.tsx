/** Search across every portal the person can open: works without an AI. The words are in the address (`?q=`). */
import { Empty, Loading, Problem, SectionHeader, sectionPath, useApi, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { SourceCard } from './Answer.tsx';
import { searchPath, type Found, type RecordAt } from './api.ts';
import { count, RecordDrawer } from './common.tsx';

export function Search({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const portal = params.get('portal') ?? '';
  const [text, setText] = useState(q);
  const [record, setRecord] = useState<RecordAt | null>(null);
  const found = useApi<Found>(q ? searchPath(org.slug, q, portal ? [portal] : []) : null);
  const search = (event: FormEvent) => {
    event.preventDefault();
    setParams(text.trim() ? { q: text.trim() } : {});
  };
  const data = q ? found.data : null;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Finds the words in the records and notes you can open. It works without an AI." />
      <Stack component="form" role="search" direction="row" spacing={1} onSubmit={search}>
        <TextField fullWidth size="small" type="search" label="Words to find" value={text} onChange={(e) => setText(e.target.value)} slotProps={{ htmlInput: { maxLength: 300 } }} />
        <Button type="submit" variant="contained" color="inherit">Search</Button>
      </Stack>
      {q && found.error && <Problem error={found.error} retry={found.reload} />}
      {q && !data && found.loading && <Loading />}
      {data && (
        <>
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, alignItems: 'center' }} role="group" aria-label="Where">
            <Chip label="Everywhere" color={portal ? 'default' : 'primary'} onClick={() => setParams({ q })} />
            {data.sources.map((s) => <Chip key={s.id} label={`${s.name} ${s.count}`} color={portal === s.id ? 'primary' : 'default'} onClick={() => setParams({ q, portal: s.id })} />)}
            <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>{count(data.total, 'record', 'records')}</Typography>
            <Button size="small" color="inherit" component={RouterLink} to={`${sectionPath(org.slug, 'overview')}?ask=${encodeURIComponent(q)}`}>Ask this as a question</Button>
          </Stack>
          {data.results.length === 0 && <Empty>No record you can open has these words. Try fewer or other words.</Empty>}
          <Stack spacing={1}>{data.results.map((r) => <SourceCard key={r.id} source={r} onOpen={setRecord} />)}</Stack>
        </>
      )}
      <RecordDrawer at={record} onClose={() => setRecord(null)} />
    </Stack>
  );
}
