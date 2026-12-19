/** A field of a form that uploads one image or PDF, with its progress and what went wrong. */
import { errorMessage, type FileValue, uploadFile, useFormField, useFormScope, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import FormHelperText from '@mui/material/FormHelperText';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import { useRef, useState } from 'react';

type Props = Readonly<{
  name: string;
  /** "Proof": the input's name, and what the messages call the file. */
  label: string;
  /** The button's text while nothing is uploaded. */
  empty: string;
  module: string;
  /** The form waits while a file is on its way. */
  onBusy: (busy: boolean) => void;
}>;

export function FormUpload({ name, label, empty, module, onBusy }: Props) {
  const { org } = usePortal();
  const { value, onChange, error, inputRef } = useFormField<FileValue | null>(name);
  const { setError } = useFormScope();
  const files = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);

  const upload = async (file: File) => {
    if (!(file.type.startsWith('image/') || file.type === 'application/pdf')) {
      setError(name, { message: `Upload the ${label.toLowerCase()} as an image or a PDF` });
      return;
    }
    setProgress(0);
    onBusy(true);
    try {
      onChange(await uploadFile(org.slug, file, { module, field: name }, setProgress));
    } catch (e) {
      setError(name, { message: errorMessage(e) });
    } finally {
      setProgress(null);
      onBusy(false);
    }
  };

  return (
    <Stack spacing={0.5}>
      <Stack direction="row" spacing={1}>
        <Button ref={inputRef} variant="outlined" color="inherit" fullWidth onClick={() => files.current!.click()}>{value ? `${label}: ${value.name}` : empty}</Button>
        <input ref={files} hidden type="file" accept="image/*,application/pdf" aria-label={label} onChange={(e) => Array.from(e.target.files!).forEach((file) => void upload(file))} />
        {value && <Button color="inherit" onClick={() => onChange(null)}>Remove</Button>}
      </Stack>
      {progress !== null && <LinearProgress variant="determinate" value={progress * 100} aria-label={`Uploading the ${label.toLowerCase()}`} />}
      {error && <FormHelperText error role="alert">{error}</FormHelperText>}
    </Stack>
  );
}
