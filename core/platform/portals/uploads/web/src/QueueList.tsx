/** The place to drop or choose files, and the list of files being sent. */
import { fileSize, StatusChip, type Tone } from '@dashapp/platform-ui';
import CloudUpload from '@mui/icons-material/CloudUpload';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import type { Item } from './queue.ts';

const STATUS: Record<Item<unknown>['status'], { label: string; tone: Tone }> = {
  waiting: { label: 'Waiting', tone: 'neutral' },
  sending: { label: 'Sending', tone: 'info' },
  done: { label: 'Done', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
};

export function DropZone({ onFiles, hint, disabled }: Readonly<{ onFiles: (files: File[]) => void; hint: string; disabled?: boolean }>) {
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!disabled) onFiles([...e.dataTransfer.files]);
  };
  return (
    <Box
      data-testid="drop-zone"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      sx={{ border: '2px dashed', borderColor: over ? 'primary.main' : 'divider', borderRadius: 2, p: 4, textAlign: 'center' }}
    >
      <CloudUpload color="disabled" fontSize="large" />
      <Typography>Drop files here, or</Typography>
      <Button variant="contained" disabled={disabled} onClick={() => picker.current!.click()} sx={{ my: 1 }}>Choose files</Button>
      <Typography variant="caption" color="text.secondary" component="p">{hint}</Typography>
      <input ref={picker} type="file" multiple hidden disabled={disabled} aria-label="Files" onChange={(e) => { const files = [...e.target.files!]; e.target.value = ''; onFiles(files); }} />
    </Box>
  );
}

type ListProps<T> = Readonly<{ items: readonly Item<T>[]; onRetry: (key: number) => void; onRemove: (key: number) => void; done: (result: T) => ReactNode }>;

export function QueueList<T>({ items, onRetry, onRemove, done }: ListProps<T>) {
  return (
    <Stack component="ul" aria-label="Files being sent" spacing={1} sx={{ listStyle: 'none', p: 0, m: 0 }}>
      {items.map((i) => (
        <Box component="li" key={i.key} aria-label={i.file.name} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography variant="body2" noWrap sx={{ flexGrow: 1 }}>{i.file.name} <Typography component="span" variant="caption" color="text.secondary">{fileSize(i.file.size)}</Typography></Typography>
            <StatusChip {...STATUS[i.status]} />
            {i.status === 'failed' && <Button size="small" onClick={() => onRetry(i.key)}>Try again</Button>}
            {i.status !== 'done' && <Button size="small" color="inherit" onClick={() => onRemove(i.key)}>{i.status === 'sending' ? 'Stop' : 'Remove'}</Button>}
          </Stack>
          {i.status === 'sending' && <LinearProgress variant="determinate" value={i.progress * 100} aria-label={`Sending ${i.file.name}`} sx={{ mt: 1 }} />}
          {i.status === 'failed' && <Typography variant="body2" color="error" role="alert">{i.problem}{i.kept.started && ' “Try again” goes on where it stopped.'}</Typography>}
          {i.status === 'done' && done(i.result!)}
        </Box>
      ))}
    </Stack>
  );
}
