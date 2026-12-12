import { Alert, Box, List, ListItemButton, ListItemText, ListSubheader, Paper, Skeleton, TextField } from '@mui/material';
import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { FileEntry } from '../api.ts';
import { FileWorkspace } from './FileWorkspace.tsx';

type Props = {
  files: FileEntry[] | null;
  error: string | null;
  emptyMessage: string;
  onSaved?: () => void;
  toolbar?: ReactNode;
};

/** Two-pane layout: grouped file list on the left, the selected file on the right (selection kept in the URL). */
export function FileBrowser({ files, error, emptyMessage, onSaved, toolbar }: Props) {
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState(params.get('q') ?? '');

  const visible = useMemo(() => {
    const query = filter.trim().toLowerCase();
    return (files ?? []).filter((file) => !query || `${file.title} ${file.path}`.toLowerCase().includes(query));
  }, [files, filter]);

  const groups = useMemo(() => {
    const map = new Map<string, FileEntry[]>();
    for (const file of visible) map.set(file.group, [...(map.get(file.group) ?? []), file]);
    return [...map.entries()];
  }, [visible]);

  const selected = params.get('file') ?? visible[0]?.path ?? files?.[0]?.path ?? null;

  const select = (path: string) => {
    const next = new URLSearchParams(params);
    next.set('file', path);
    setParams(next);
  };

  if (error) return <Alert severity="error">{error}</Alert>;

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '300px 1fr' }, gap: 2, alignItems: 'start' }}>
      <Paper variant="outlined" sx={{ position: { md: 'sticky' }, top: 72, maxHeight: { md: 'calc(100vh - 92px)' }, overflowY: 'auto' }}>
        <Box sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
          {toolbar}
          <TextField size="small" placeholder="Filter files" value={filter} onChange={(event) => setFilter(event.target.value)} slotProps={{ htmlInput: { 'aria-label': 'Filter files' } }} />
        </Box>
        {!files ? (
          <Box sx={{ p: 2 }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={36} />)}</Box>
        ) : groups.length === 0 ? (
          <Alert severity="info" sx={{ m: 1.5 }}>{emptyMessage}</Alert>
        ) : (
          groups.map(([group, entries]) => (
            <List key={group} dense subheader={<ListSubheader>{group}</ListSubheader>}>
              {entries.map((file) => (
                <ListItemButton key={file.path} selected={file.path === selected} onClick={() => select(file.path)}>
                  <ListItemText primary={file.title} secondary={file.path} slotProps={{ secondary: { noWrap: true } }} />
                </ListItemButton>
              ))}
            </List>
          ))
        )}
      </Paper>
      {selected ? <FileWorkspace key={selected} path={selected} onSaved={onSaved} /> : <Alert severity="info">{emptyMessage}</Alert>}
    </Box>
  );
}
