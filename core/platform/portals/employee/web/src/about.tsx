/** How I work, as HR has it, and what I show of myself (photo, bio and links) with the form that changes it. */
import {
  Card, FormDialog, FormRows, FormText, KeyValues, uiLocale, useFormField, useFormScope, usePortal, useSchemaForm,
} from '@dashapp/platform-ui';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import FormHelperText from '@mui/material/FormHelperText';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { Said } from './common.tsx';
import { photoUrl, saveAbout, type Shown, type Work } from './people.ts';
import { aboutSchema } from './schemas.ts';

const LINKS_MAX = 8;
const COMPANY = 'As the company';
const WORK_TIME: Record<string, string> = { full: 'Full time', part: 'Part time' };
export const WORK_FROM: Record<string, string> = { office: 'Office', remote: 'Remote', hybrid: 'Office and remote' };
const DAYS: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

/** A country's name for its two letters; one that HR named itself stays as it is. */
const country = (code = '') => (/^[a-z]{2}$/.test(code) ? new Intl.DisplayNames(uiLocale(), { type: 'region' }).of(code.toUpperCase()) : code);

/** "Leeds, United Kingdom"; '' when HR wrote no place. */
export const placeOf = (p: Pick<Shown, 'city' | 'region' | 'country'>) => [p.city, p.region, country(p.country)].filter(Boolean).join(', ');

export function WorkCard({ work: w }: Readonly<{ work: Work }>) {
  const hours = w.shiftStarts && w.shiftEnds ? ` (${w.shiftStarts} to ${w.shiftEnds})` : '';
  const from = WORK_FROM[w.workFrom ?? ''];
  return (
    <Card title="How I work">
      <KeyValues
        columns={3}
        items={[
          ['Position', w.position], ['Team', w.team], ['Grade', w.grade],
          ['Shift', w.shift && `${w.shift}${hours}`], ['Working time', WORK_TIME[w.workTime ?? '']],
          ['Works from', [from, w.workNote].filter(Boolean).join(' · ')],
          ['Hours a day', w.hoursPerDay ?? COMPANY],
          ['Work days', (w.workDays ?? []).map((d) => DAYS[d]).join(', ') || COMPANY],
          ['Place', placeOf(w) || COMPANY],
        ]}
      />
    </Card>
  );
}

/** Links someone shows; nothing without any. */
export function Links({ links }: Readonly<{ links: Shown['links'] }>) {
  return (links ?? []).map((l) => <Link key={l.url} variant="body2" href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</Link>);
}

export function AboutCard({ name, email, work, readOnly, onSaved }: Readonly<{ name: string; email: string; work: Work; readOnly: boolean; onSaved: () => void }>) {
  const { org } = usePortal();
  const [editing, setEditing] = useState(false);
  const photo = photoUrl(org.slug, email, work.photo);
  const saved = () => {
    setEditing(false);
    onSaved();
  };
  return (
    <Card title="About me" action={<Button size="small" disabled={readOnly} onClick={() => setEditing(true)}>Edit about me</Button>}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
        <Avatar src={photo} alt={name} sx={{ width: 72, height: 72 }}>{name.slice(0, 1)}</Avatar>
        <Stack spacing={0.5}>
          {work.bio ? <Said>{work.bio}</Said> : <Typography variant="body2" color="text.secondary">Add a photo and a few words, so colleagues know who you are.</Typography>}
          <Links links={work.links} />
        </Stack>
      </Stack>
      {editing && <AboutDialog name={name} photo={photo} work={work} onClose={() => setEditing(false)} onSaved={saved} />}
    </Card>
  );
}

function AboutDialog({ name, photo, work, onClose, onSaved }: Readonly<{ name: string; photo?: string; work: Work; onClose: () => void; onSaved: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(aboutSchema, {
    defaultValues: { bio: work.bio ?? '', links: work.links ?? [], photo: undefined as string | undefined },
    onSubmit: async (values) => {
      await saveAbout(org.slug, values);
      onSaved();
    },
  });
  return (
    <FormDialog title="About me" description="Everyone in your organization sees this on the People page." form={form} onClose={onClose}>
      <PhotoInput name={name} now={photo} />
      <FormText name="bio" label="A few words about you" multiline minRows={3} />
      <FormRows name="links" label="Links" addLabel="Add a link" max={LINKS_MAX} newRow={() => ({ label: '', url: '' })} rowTitle={(_, i) => `Link ${i + 1}`}>
        {(nameOf) => (
          <Stack spacing={1.5}>
            <FormText name={nameOf('label')} label="Name of the link" required hint="Such as Portfolio." />
            <FormText name={nameOf('url')} label="Address of the link" required />
          </Stack>
        )}
      </FormRows>
    </FormDialog>
  );
}

const SIDE = 256;
/** The middle of a picture as a small square JPEG, so that a phone's photo fits. Throws when the file is no picture. */
async function smallSquare(file: File): Promise<string> {
  const image = await createImageBitmap(file);
  const cut = Math.min(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const [left, top] = [image.width, image.height].map((length) => (length - cut) / 2) as [number, number];
  canvas.getContext('2d')!.drawImage(image, left, top, cut, cut, 0, 0, SIDE, SIDE);
  return canvas.toDataURL('image/jpeg', 0.85);
}

function PhotoInput({ name, now }: Readonly<{ name: string; now?: string }>) {
  const photo = useFormField<string | undefined>('photo');
  const { setError } = useFormScope();
  const files = useRef<HTMLInputElement>(null);
  const shown = photo.value ?? now;
  const take = (file: File) => smallSquare(file).then(photo.onChange, () => setError('photo', { message: 'This file is not a picture. Use a PNG, JPEG or WebP.' }));
  return (
    <Stack spacing={1}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Avatar src={shown || undefined} alt={name} sx={{ width: 72, height: 72 }}>{name.slice(0, 1)}</Avatar>
        <Button ref={photo.inputRef} color="inherit" variant="outlined" onClick={() => files.current!.click()}>{shown ? 'Change photo' : 'Add a photo'}</Button>
        {shown && <Button color="error" onClick={() => photo.onChange('')}>Take it away</Button>}
      </Stack>
      <input ref={files} type="file" hidden aria-label="Photo" accept="image/png,image/jpeg,image/webp" onChange={(e) => Array.from(e.target.files!).forEach((file) => void take(file))} />
      {photo.error && <FormHelperText error role="alert">{photo.error}</FormHelperText>}
    </Stack>
  );
}
