/**
 * Signing a document or contract: who signs (full name, designation, initials) and the signature itself, drawn,
 * typed or uploaded. Every way ends as a PNG (or the uploaded image) stored with the record; the signing date is
 * the server's, never the signer's.
 */
import { FormDialog, check, formatDate, uploadFile, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRef, useState, type PointerEvent, type RefObject } from 'react';
import { api, str, type SignatureInput } from './api.ts';
import { signatureSchema } from './schemas.ts';

type Method = SignatureInput['method'];
export const MAX_BYTES = 5 * 1024 * 1024;
const WIDTH = 520;
const HEIGHT = 160;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const NO_CANVAS = 'Your browser could not make the signature image. Upload one instead.';

/** Initials from a full name: "Nisha Rao" → "NR". */
export const initialsOf = (name: string): string =>
  name.trim().split(/\s+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase()).join('').slice(0, 12);

function canvasFile(canvas: HTMLCanvasElement): Promise<File> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob !== 'function') {
      reject(new Error(NO_CANVAS));
      return;
    }
    canvas.toBlob((blob) => (blob ? resolve(new File([blob], 'signature.png', { type: 'image/png' })) : reject(new Error(NO_CANVAS))), 'image/png');
  });
}

/** The typed name in a handwriting-like face, as an image. */
function typedCanvas(text: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(NO_CANVAS);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = '#111111';
  ctx.font = 'italic 48px "Segoe Script", "Brush Script MT", cursive';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 16, HEIGHT / 2, WIDTH - 32);
  return canvas;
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
        component="canvas" ref={canvasRef} width={WIDTH} height={HEIGHT} aria-label="Draw your signature"
        sx={{ width: '100%', maxWidth: WIDTH, aspectRatio: `${WIDTH} / ${HEIGHT}`, border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'common.white', touchAction: 'none', cursor: 'crosshair' }}
        onPointerDown={(e: PointerEvent<HTMLCanvasElement>) => {
          const c = e.currentTarget.getContext('2d');
          if (!c) return;
          pen.current = c;
          const p = point(e);
          c.lineWidth = 2.5;
          c.lineCap = 'round';
          c.strokeStyle = '#111111';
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
      <Box>
        <Button size="small" onClick={() => {
          const el = canvasRef.current as HTMLCanvasElement;
          el.getContext('2d')?.clearRect(0, 0, el.width, el.height);
          onDrawn(false);
        }}>Clear</Button>
      </Box>
    </Stack>
  );
}

type Props = Readonly<{
  module: 'documents' | 'contracts';
  record: PortalRecord;
  onClose: () => void;
  onSigned: (record: PortalRecord) => void;
}>;

export function SignDialog({ module, record, onClose, onSigned }: Props) {
  const { org, session } = usePortal();
  const [draft, setDraft] = useState({ fullName: session.user.name, designation: '', initials: initialsOf(session.user.name) });
  const [method, setMethod] = useState<Method>('draw');
  const [typed, setTyped] = useState('');
  const [drawn, setDrawn] = useState(false);
  const [upload, setUpload] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const set = (key: keyof typeof draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const what = module === 'documents' ? 'document' : 'contract';

  const image = async (): Promise<File> => {
    if (method === 'upload') return upload as File;
    if (method === 'type') return canvasFile(typedCanvas(typed.trim()));
    // The draw tab is showing, so its canvas is mounted.
    return canvasFile(canvas.current as HTMLCanvasElement);
  };

  return (
    <FormDialog
      title={`Sign “${str(record.values.title)}”`}
      description={`Once everyone has signed, the ${what} is locked and can no longer be edited.`}
      submitLabel="Sign"
      busyLabel="Signing…"
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(signatureSchema, draft);
        const found: Record<string, string> = checked.ok ? {} : { ...checked.errors };
        if (method === 'draw' && !drawn) found.signature = 'A signature is required';
        if (method === 'type' && !typed.trim()) found.signature = 'A signature is required';
        if (method === 'upload') {
          if (!upload) found.signature = 'A signature is required';
          else if (!IMAGE_TYPES.includes(upload.type)) found.signature = 'Upload a PNG, JPEG or WebP image';
          else if (upload.size > MAX_BYTES) found.signature = 'The signature image must be 5 MB or smaller';
        }
        if (!checked.ok || Object.keys(found).length) {
          setErrors(found);
          return { fields: found };
        }
        setErrors({});
        const file = await image();
        const stored = await uploadFile(org.slug, file, { module, field: 'signatures' });
        const signed = await api.sign(org.slug, module, record.id, { ...checked.value, method, signature: { id: stored.id } });
        onSigned(signed);
      }}
    >
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField label="Full name" value={draft.fullName} onChange={set('fullName')} error={Boolean(errors.fullName)} helperText={errors.fullName} size="small" fullWidth />
        <TextField label="Designation" value={draft.designation} onChange={set('designation')} error={Boolean(errors.designation)} helperText={errors.designation} size="small" fullWidth />
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField label="Initials" value={draft.initials} onChange={set('initials')} error={Boolean(errors.initials)} helperText={errors.initials} size="small" fullWidth />
        <TextField label="Signing date" value={formatDate(new Date().toISOString().slice(0, 10))} disabled helperText="Set by the server when you sign" size="small" fullWidth />
      </Stack>
      <Typography variant="subtitle2">Signature</Typography>
      <Tabs value={method} onChange={(_, v: Method) => { setMethod(v); setErrors((e) => ({ ...e, signature: '' })); }} aria-label="How to sign">
        <Tab value="draw" label="Draw" />
        <Tab value="type" label="Type" />
        <Tab value="upload" label="Upload" />
      </Tabs>
      {method === 'draw' && <DrawPad canvasRef={canvas} onDrawn={setDrawn} />}
      {method === 'type' && (
        <TextField label="Type your signature" placeholder={draft.fullName || 'Your name'} value={typed} onChange={(e) => setTyped(e.target.value)} size="small" fullWidth />
      )}
      {method === 'upload' && (
        <Stack spacing={0.5}>
          <Button component="label" variant="outlined" color="inherit" sx={{ alignSelf: 'flex-start' }}>
            Choose image
            <input hidden type="file" accept={IMAGE_TYPES.join(',')} aria-label="Signature image" onChange={(e) => setUpload(e.target.files?.[0] ?? null)} />
          </Button>
          <Typography variant="caption" color="text.secondary">{upload ? upload.name : 'PNG, JPEG or WebP, at most 5 MB.'}</Typography>
        </Stack>
      )}
      {errors.signature && <Alert severity="error">{errors.signature}</Alert>}
    </FormDialog>
  );
}
