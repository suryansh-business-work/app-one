/** A button that uploads one image or PDF into a file field, with its progress and what went wrong. */
import { errorMessage, type FileValue, uploadFile, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';

type Props = Readonly<{
  /** "Proof": the input's name, and what the messages call the file. */
  label: string;
  /** The button's text while nothing is uploaded. */
  empty: string;
  target: { module: string; field: string };
  value: FileValue | null;
  onChange: (file: FileValue | null) => void;
  /** The form waits while a file is on its way. */
  onBusy: (busy: boolean) => void;
  error?: string;
}>;

export function FileButton({ label, empty, target, value, onChange, onBusy, error }: Props) {
  const { org } = usePortal();
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState('');

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!(file.type.startsWith('image/') || file.type === 'application/pdf')) {
      setFailed(`Upload the ${label.toLowerCase()} as an image or a PDF`);
      return;
    }
    setFailed('');
    setProgress(0);
    onBusy(true);
    try {
      onChange(await uploadFile(org.slug, file, target, setProgress));
    } catch (e) {
      setFailed(errorMessage(e));
    } finally {
      setProgress(null);
      onBusy(false);
    }
  };
  const problem = failed || error;

  return (
    <Stack spacing={0.5}>
      <Stack direction="row" spacing={1}>
        <Button component="label" variant="outlined" color="inherit" fullWidth>
          {value ? `${label}: ${value.name}` : empty}
          <input hidden type="file" accept="image/*,application/pdf" aria-label={label} onChange={(e) => void upload(e.target.files?.[0])} />
        </Button>
        {value && <Button color="inherit" onClick={() => onChange(null)}>Remove</Button>}
      </Stack>
      {progress !== null && <LinearProgress variant="determinate" value={progress * 100} />}
      {problem && <Typography variant="caption" color="error">{problem}</Typography>}
    </Stack>
  );
}
