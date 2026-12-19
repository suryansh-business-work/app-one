import UploadFile from '@mui/icons-material/UploadFileOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useContext, useId, useRef, useState, type ChangeEvent, type Ref } from 'react';
import { t } from '../i18n/texts.ts';
import { errorMessage, uploadFile } from '../api.ts';
import { PortalContext } from '../context.ts';
import { acceptList, fileAccepts, LIMITS, maxFileBytes } from '../fields.ts';
import type { Field, FileValue } from '../types.ts';
import { FileChips } from './FileChips.tsx';

type Props = Readonly<{
  field: Field; files: readonly FileValue[]; onChange: (files: FileValue[]) => void;
  label: string; help: string; error?: string; org?: string; module?: string;
  /** The button, for a form that moves focus to a wrong field. */
  inputRef?: Ref<HTMLButtonElement>;
}>;

/**
 * Upload button with progress and errors, and the field's files as chips (thumbnails for images) that open or
 * download them and can be removed. Files upload as soon as they are chosen; the record keeps them when it is saved.
 */
export function FileInput({ field, files, onChange, label, help, error, org: orgProp, module, inputRef }: Props) {
  const portal = useContext(PortalContext);
  const org = orgProp ?? portal?.org.slug ?? null;
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const room = field.multiple ? LIMITS.files - files.length : 1;
  const maxMb = Math.round(maxFileBytes(field) / (1024 * 1024));

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!org || chosen.length === 0) return;
    setProblem(null);
    if (chosen.length > room) {
      setProblem(field.multiple ? t('Attach at most {{max}} files.', { max: LIMITS.files }) : t('Choose one file.'));
      return;
    }
    const tooBig = chosen.find((file) => file.size > maxFileBytes(field));
    if (tooBig) {
      setProblem(t('{{file}} is larger than {{max}} MB.', { file: tooBig.name, max: maxMb }));
      return;
    }
    const wrongType = chosen.find((file) => file.type && !fileAccepts(field, file.type));
    if (wrongType) {
      setProblem(t('{{field}} does not take files like {{file}}.', { field: field.label, file: wrongType.name }));
      return;
    }
    const uploaded: FileValue[] = [];
    const target = module ? { module, field: field.key } : null;
    for (const [index, file] of chosen.entries()) {
      setProgress(index / chosen.length);
      try {
        uploaded.push(await uploadFile(org, file, target, (fraction) => setProgress((index + fraction) / chosen.length)));
      } catch (err) {
        setProblem(`${file.name}: ${errorMessage(err)}`);
        break;
      }
    }
    setProgress(null);
    if (uploaded.length > 0) onChange(field.multiple ? [...files, ...uploaded] : uploaded.slice(-1));
  };

  const message = problem ?? error ?? help;
  const wrong = Boolean(problem ?? error);
  return (
    <Stack spacing={0.75} role="group" aria-labelledby={`${id}-label`}>
      <FormLabel id={`${id}-label`} required={field.required} error={wrong} sx={{ fontSize: 13 }}>{label}</FormLabel>
      {files.length > 0 && <FileChips files={files} org={org} onDelete={(file) => onChange(files.filter((f) => f.id !== file.id))} />}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Button
          ref={inputRef} aria-describedby={message ? `${id}-help` : undefined}
          variant="outlined" color="inherit" size="small" startIcon={<UploadFile />} disabled={progress !== null || room <= 0 || !org}
          onClick={() => input.current?.click()}
        >
          {files.length > 0 && !field.multiple ? t('Replace') : t('Upload')}
        </Button>
        <Typography variant="caption" color="text.secondary">{field.multiple ? t('Up to {{max}} MB, {{count}} files', { max: maxMb, count: LIMITS.files }) : t('Up to {{max}} MB', { max: maxMb })}</Typography>
        <Box
          component="input" ref={input} type="file" tabIndex={-1} aria-hidden accept={acceptList(field).join(',')} multiple={field.multiple}
          aria-label={t('Upload {{field}}', { field: field.label })} onChange={(event: ChangeEvent<HTMLInputElement>) => void choose(event)}
          sx={{ position: 'absolute', width: '1px', height: '1px', opacity: 0, overflow: 'hidden', pointerEvents: 'none' }}
        />
      </Stack>
      {progress !== null && <LinearProgress variant="determinate" value={Math.round(progress * 100)} aria-label={t('Uploading {{field}}', { field: field.label })} />}
      {message && <FormHelperText id={`${id}-help`} error={wrong} sx={{ mt: 0 }}>{message}</FormHelperText>}
    </Stack>
  );
}
