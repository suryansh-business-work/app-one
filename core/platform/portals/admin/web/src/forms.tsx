/** What the Admin forms share: the reason, a choice of portals, and pictures that upload as soon as they are chosen. */
import { errorMessage, FormAutocomplete, FormText, uploadFile, useFormField, useFormScope, usePortal, type FileValue, type FormTextProps } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';

/** Why: every change of access needs it, and the history keeps it. */
export function ReasonField({ label = 'Reason', hint = 'Kept in the history.' }: Pick<FormTextProps, 'label' | 'hint'>) {
  return <FormText name="reason" label={label} hint={hint} multiline minRows={2} />;
}

/** Portals by the names people know. */
export function PortalsField({ hint, without = [] }: Readonly<{ hint: string; without?: readonly string[] }>) {
  const { session } = usePortal();
  const open = session.apps.filter((a) => !without.includes(a.id));
  return <FormAutocomplete multiple name="portals" label="Portals" hint={hint} options={open.map((a) => ({ value: a.id, label: a.name }))} />;
}

type Pictures = Readonly<{
  name: string; label: string; module: string; disabled?: boolean;
  /** Keep the ones that are there and add to them, up to this many. */
  upTo?: number;
  /** Tells the form around it, which waits with saving. */
  onBusy: (busy: boolean) => void;
}>;

/** One picture, or with `upTo` several. The form holds a list of them. */
export function PicturesField({ name, label, module, disabled, upTo, onBusy }: Pictures) {
  const { org } = usePortal();
  const form = useFormScope();
  const { value, error, onChange, inputRef } = useFormField<FileValue[]>(name);
  const [busy, setBusy] = useState(false);
  const wait = (on: boolean) => {
    setBusy(on);
    onBusy(on);
  };
  const say = (message: string) => form.setError(name, { type: 'upload', message });
  const upload = async (picked: FileList) => {
    const chosen = [...picked];
    if (chosen.length === 0) return;
    if (chosen.some((f) => !f.type.startsWith('image/'))) return say('Upload an image');
    if (upTo && value.length + chosen.length > upTo) return say(`Use at most ${upTo} images`);
    form.clearErrors(name);
    wait(true);
    try {
      let all = value;
      for (const file of chosen) {
        const next = await uploadFile(org.slug, file, { module, field: name });
        all = upTo ? [...all, next] : [next];
        onChange(all);
      }
    } catch (failed) {
      say(errorMessage(failed));
    } finally {
      wait(false);
    }
  };
  const has = value.length > 0 && !upTo ? `${label}: ${value[0]!.name}` : upTo ? `Add to the ${label.toLowerCase()}` : `Upload ${label.toLowerCase()}`;
  return (
    <Stack spacing={0.5}>
      <Button component="label" variant="outlined" color="inherit" disabled={disabled || busy} sx={{ minHeight: 44 }}>
        {busy ? 'Uploading…' : has}
        <input hidden type="file" accept="image/*" multiple={Boolean(upTo)} aria-label={label} ref={inputRef} onChange={(e) => void upload(e.target.files!)} />
      </Button>
      {!disabled && value.length > 0 && (
        <Stack direction="row" useFlexGap spacing={0.5} sx={{ flexWrap: 'wrap' }}>
          {upTo
            ? value.map((f) => <Chip key={f.id} label={f.name} onDelete={() => onChange(value.filter((x) => x.id !== f.id))} />)
            : <Button size="small" color="inherit" onClick={() => onChange([])} aria-label={`Remove ${label.toLowerCase()}`}>Remove</Button>}
        </Stack>
      )}
      {error && <Typography variant="caption" color="error" role="alert">{error}</Typography>}
    </Stack>
  );
}
