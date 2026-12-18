/**
 * Who signs and with what: full name, role, initials and the signature itself, drawn, typed or uploaded. The same
 * fields are used in the portal and on the public signing page. Every way ends as a small JPEG on white paper, which
 * is what the signed PDF shows; the signing date is the server's, never the signer's.
 */
import { check, formatDate } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import type { SignMethod } from './api.ts';
import { FilePick, useDraft } from './common.tsx';
import { signatureSchema } from './schemas.ts';

export const METHODS: SignMethod[] = ['draw', 'type', 'upload'];
const METHOD_LABELS: Record<SignMethod, string> = { draw: 'Draw', type: 'Type', upload: 'Upload' };
export const MAX_BYTES = 5 * 1024 * 1024;
const WIDTH = 520;
const HEIGHT = 160;
const INK = '#111111';
const HAND = '"Segoe Script", "Brush Script MT", cursive';
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const NO_CANVAS = 'Your browser could not make the signature image. Try another browser.';
const NO_IMAGE = 'This image could not be read. Choose another one.';
const NEEDED = 'A signature is required';

/** Initials from a full name: "Nisha Rao" → "NR". */
export const initialsOf = (name: string): string =>
  name.trim().split(/\s+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase()).join('').slice(0, 12);

/** A picture as a `data:` address, the only kind besides the portal's own that its pages may show. */
export const dataUrl = (file: File): Promise<string> =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });

/** White paper the size of a signature, drawn on by `ink`, as a JPEG file. */
function onPaper(ink: (pen: CanvasRenderingContext2D) => void): Promise<File> {
  return new Promise((resolve, reject) => {
    const paper = document.createElement('canvas');
    paper.width = WIDTH;
    paper.height = HEIGHT;
    const pen = paper.getContext('2d');
    if (!pen) {
      reject(new Error(NO_CANVAS));
      return;
    }
    pen.fillStyle = '#ffffff';
    pen.fillRect(0, 0, WIDTH, HEIGHT);
    ink(pen);
    paper.toBlob((blob) => (blob ? resolve(new File([blob], 'signature.jpg', { type: 'image/jpeg' })) : reject(new Error(NO_CANVAS))), 'image/jpeg', 0.9);
  });
}

function typedOnPaper(text: string): Promise<File> {
  return onPaper((pen) => {
    pen.fillStyle = INK;
    pen.font = `italic 48px ${HAND}`;
    pen.textBaseline = 'middle';
    pen.fillText(text, 16, HEIGHT / 2, WIDTH - 32);
  });
}

/** The uploaded image, whole and in its own shape, in the middle of the paper. */
async function uploadedOnPaper(file: File): Promise<File> {
  const picture = await createImageBitmap(file).catch(() => { throw new Error(NO_IMAGE); });
  const scale = Math.min(WIDTH / picture.width, HEIGHT / picture.height, 1);
  const [w, h] = [picture.width * scale, picture.height * scale];
  return onPaper((pen) => pen.drawImage(picture, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h));
}

function DrawPad({ canvasRef, onDrawn }: Readonly<{ canvasRef: RefObject<HTMLCanvasElement | null>; onDrawn: (drawn: boolean) => void }>) {
  // The pen while a stroke is in progress; null between strokes.
  const pen = useRef<CanvasRenderingContext2D | null>(null);
  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / (box.width || WIDTH)) * WIDTH, y: ((e.clientY - box.top) / (box.height || HEIGHT)) * HEIGHT };
  };
  return (
    <Stack spacing={1}>
      <Box
        component="canvas" ref={canvasRef} width={WIDTH} height={HEIGHT} role="img" aria-label="Draw your signature"
        sx={{ width: '100%', maxWidth: WIDTH, aspectRatio: `${WIDTH} / ${HEIGHT}`, border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'common.white', touchAction: 'none', cursor: 'crosshair' }}
        onPointerDown={(e: PointerEvent<HTMLCanvasElement>) => {
          const c = e.currentTarget.getContext('2d');
          if (!c) return;
          pen.current = c;
          const p = point(e);
          c.lineWidth = 2.5;
          c.lineCap = 'round';
          c.strokeStyle = INK;
          c.beginPath();
          c.moveTo(p.x, p.y);
        }}
        onPointerMove={(e: PointerEvent<HTMLCanvasElement>) => {
          const c = pen.current;
          if (!c) return;
          const p = point(e);
          c.lineTo(p.x, p.y);
          c.stroke();
          onDrawn(true);
        }}
        onPointerUp={() => { pen.current = null; }}
        onPointerLeave={() => { pen.current = null; }}
      />
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button color="inherit" onClick={() => {
          const el = canvasRef.current as HTMLCanvasElement;
          el.getContext('2d')?.clearRect(0, 0, el.width, el.height);
          onDrawn(false);
        }}>Clear</Button>
        <Typography variant="caption" color="text.secondary">Use your finger or the mouse. With a keyboard, type your signature instead.</Typography>
      </Stack>
    </Stack>
  );
}

/** The chosen image as it will look, before it is used. */
function Preview({ file }: Readonly<{ file: File }>) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void dataUrl(file).then((made) => { if (current) setUrl(made); });
    return () => { current = false; };
  }, [file]);
  if (!url) return null;
  return <Box component="img" src={url} alt="Your signature" sx={{ maxWidth: '100%', maxHeight: HEIGHT, objectFit: 'contain', alignSelf: 'flex-start', bgcolor: 'common.white', border: 1, borderColor: 'divider', borderRadius: 1 }} />;
}

export type SignedBy = { fullName: string; designation: string; initials: string; method: SignMethod };

/** The state of the signature fields. `sign` checks them and gives who signed and the image, or the errors. */
export function useSignature(name: string, designation = '', methods: SignMethod[] = METHODS) {
  const form = useDraft({ fullName: name, designation, initials: initialsOf(name) });
  const [chosen, setChosen] = useState<SignMethod>('draw');
  const [typed, setTyped] = useState('');
  const [drawn, setDrawn] = useState(false);
  const [upload, setUpload] = useState<File | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const method = methods.includes(chosen) ? chosen : methods[0] ?? 'draw';

  const problem = (): string | null => {
    if (method === 'draw') return drawn ? null : NEEDED;
    if (method === 'type') return typed.trim() ? null : NEEDED;
    if (!upload) return NEEDED;
    if (!IMAGE_TYPES.includes(upload.type)) return 'Upload a PNG, JPEG or WebP image';
    return upload.size > MAX_BYTES ? 'The signature image must be 5 MB or smaller' : null;
  };
  const image = (): Promise<File> => {
    if (method === 'upload') return uploadedOnPaper(upload as File);
    if (method === 'type') return typedOnPaper(typed.trim());
    // The draw tab is showing, so its canvas is mounted.
    return onPaper((pen) => pen.drawImage(canvas.current as HTMLCanvasElement, 0, 0));
  };
  const sign = async (): Promise<{ by: SignedBy; image: File } | { fields: Record<string, string> }> => {
    const checked = check(signatureSchema, form.draft);
    const missing = problem();
    if (!checked.ok || missing) {
      const fields = { ...(checked.ok ? {} : checked.errors), ...(missing ? { signature: missing } : {}) };
      form.setErrors(fields);
      return { fields };
    }
    form.setErrors({});
    return { by: { ...checked.value, method }, image: await image() };
  };
  return { form, method, setMethod: setChosen, typed, setTyped, setDrawn, upload, setUpload, canvas, methods, sign };
}

export function SignatureFields({ of: s }: Readonly<{ of: ReturnType<typeof useSignature> }>) {
  const { text, errors, setErrors, draft } = s.form;
  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {text('fullName', 'Full name', { autoComplete: 'name' })}
        {text('designation', 'Designation', { autoComplete: 'organization-title' })}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {text('initials', 'Initials')}
        <TextField label="Signing date" value={formatDate(new Date().toISOString().slice(0, 10))} disabled helperText="Set by the server when you sign" fullWidth />
      </Stack>
      <Typography variant="subtitle2">Signature</Typography>
      <Tabs value={s.method} onChange={(_, v: SignMethod) => { s.setMethod(v); setErrors((e) => ({ ...e, signature: '' })); }} aria-label="How to sign">
        {s.methods.map((m) => <Tab key={m} value={m} label={METHOD_LABELS[m]} />)}
      </Tabs>
      {s.method === 'draw' && <DrawPad canvasRef={s.canvas} onDrawn={s.setDrawn} />}
      {s.method === 'type' && (
        <>
          <TextField label="Type your signature" placeholder={draft.fullName || 'Your name'} value={s.typed} onChange={(e) => s.setTyped(e.target.value)} fullWidth />
          {s.typed.trim() && (
            <Box aria-hidden sx={{ fontFamily: HAND, fontStyle: 'italic', fontSize: 40, color: INK, bgcolor: 'common.white', border: 1, borderColor: 'divider', borderRadius: 1, px: 2, py: 1, overflowWrap: 'anywhere' }}>{s.typed}</Box>
          )}
        </>
      )}
      {s.method === 'upload' && (
        <Stack spacing={1}>
          <Box><FilePick label="Choose image" name="Signature image" accept={IMAGE_TYPES.join(',')} onPick={s.setUpload} /></Box>
          <Typography variant="caption" color="text.secondary">{s.upload ? s.upload.name : 'PNG, JPEG or WebP, at most 5 MB.'}</Typography>
          {s.upload && <Preview file={s.upload} />}
        </Stack>
      )}
      {errors.signature && <Alert severity="error">{errors.signature}</Alert>}
    </>
  );
}
