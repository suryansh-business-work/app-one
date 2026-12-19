/**
 * Pictures a visitor adds to a problem report. The public address takes at most 240 KB, so a larger one is drawn
 * smaller in the browser first.
 */
import { errorMessage } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import FormHelperText from '@mui/material/FormHelperText';
import Stack from '@mui/material/Stack';
import { useRef, useState, type ChangeEvent } from 'react';

const MOST = 240 * 1024;
const PICTURES = 3;
const READY = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

export type Sent = { id: string; name: string };

async function drawn(picture: ImageBitmap, side: number): Promise<Blob | null> {
  const scale = Math.min(1, side / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const pen = canvas.getContext('2d')!;
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => { canvas.toBlob(done, 'image/jpeg', 0.8); });
}

/** The picture itself when it fits, or a smaller JPEG of it. */
export async function fitted(file: File): Promise<Blob> {
  if (file.size <= MOST && READY.includes(file.type)) return file;
  const picture = await createImageBitmap(file).catch(() => { throw new Error('Use a picture, such as a PNG or a JPEG.'); });
  for (const side of [1600, 1200, 900, 600, 400]) {
    const smaller = await drawn(picture, side);
    if (smaller && smaller.size <= MOST) return smaller;
  }
  throw new Error('This picture cannot be made small enough. Try a part of the screen.');
}

async function sendPicture(token: string, file: File): Promise<Sent> {
  const body = await fitted(file);
  const answer = await fetch(`/api/tech/status/${encodeURIComponent(token)}/screenshots`, {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': body.type, 'x-portal-request': '1' }, body,
  });
  const said = await answer.json() as { id?: string; error?: string };
  if (!said.id) throw new Error(said.error);
  return { id: said.id, name: file.name };
}

/** Up to three pictures, sent as soon as they are chosen. */
export function PictureField({ token, sent, onChange }: Readonly<{ token: string; sent: Sent[]; onChange: (sent: Sent[]) => void }>) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files!).slice(0, PICTURES - sent.length);
    event.target.value = '';
    setProblem('');
    setBusy(true);
    const all = [...sent];
    try {
      for (const file of files) all.push(await sendPicture(token, file));
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      onChange(all);
      setBusy(false);
    }
  };
  return (
    <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
      <input ref={input} type="file" accept="image/*" multiple hidden aria-label="Choose pictures" onChange={(e) => void choose(e)} />
      <Button color="inherit" variant="outlined" disabled={busy || sent.length >= PICTURES} onClick={() => input.current!.click()}>{busy ? 'Adding…' : 'Add a picture'}</Button>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        {sent.map((p) => <Chip key={p.id} label={p.name} onDelete={() => onChange(sent.filter((s) => s.id !== p.id))} />)}
      </Stack>
      <FormHelperText error={Boolean(problem)} role={problem ? 'alert' : undefined}>{problem || 'Up to 3. Hide anything private first.'}</FormHelperText>
    </Stack>
  );
}
