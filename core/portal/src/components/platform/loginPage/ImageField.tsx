import Upload from '@mui/icons-material/FileUploadOutlined';
import { Box, Button, FormHelperText, Stack, Typography } from '@mui/material';
import { useId, useRef, useState } from 'react';
import { IMAGE_ACCEPT, prepareImage, type ImageRule, type PickedImage } from './prepareImage.ts';

/** undefined: as saved; null: will be removed; otherwise the new picture. All of it waits for Save. */
export type ImageChange = PickedImage | null | undefined;

type Props = Readonly<{
  label: string; hint: string; savedUrl: string | null; change: ImageChange; rule: ImageRule; error?: string | undefined; onChange: (change: ImageChange) => void;
}>;

export function ImageField({ label, hint, savedUrl, change, rule, error, onChange }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = change === undefined ? savedUrl : (change?.url ?? null);
  const message = problem ?? error;

  const pick = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    setProblem(null);
    setBusy(true);
    try {
      onChange(await prepareImage(file, rule));
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'This file could not be read as an image.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`}>
      <Typography id={`${id}-label`} variant="subtitle2">{label}</Typography>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mt: 0.5, flexWrap: 'wrap', rowGap: 1 }}>
        <Box
          sx={{ width: 96, height: 60, flexShrink: 0, border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden', display: 'grid', placeItems: 'center', bgcolor: shown ? '#ffffff' : 'action.hover' }}
        >
          {shown
            ? <Box component="img" src={shown} alt="" sx={{ width: '100%', height: '100%', objectFit: rule.keepAlpha ? 'contain' : 'cover' }} />
            : <Typography variant="caption" color="text.secondary">None</Typography>}
        </Box>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
          <Button variant="outlined" startIcon={<Upload />} onClick={() => input.current?.click()} disabled={busy}>{busy ? 'Preparing…' : shown ? 'Replace' : 'Upload'}</Button>
          {shown && <Button color="error" onClick={() => { setProblem(null); onChange(savedUrl ? null : undefined); }} disabled={busy}>Remove</Button>}
          {change === null && <Button onClick={() => onChange(undefined)}>Undo</Button>}
        </Stack>
      </Stack>
      <input ref={input} type="file" accept={IMAGE_ACCEPT} hidden aria-label={`${label} file`} onChange={(event) => void pick(event.target.files?.[0])} />
      <FormHelperText id={`${id}-help`} error={!!message} aria-live="polite" sx={{ mx: 0 }}>{message ?? hint}</FormHelperText>
    </Box>
  );
}
