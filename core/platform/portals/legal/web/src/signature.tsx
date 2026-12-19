/**
 * Who signs and with what: full name, role, initials and the signature itself, drawn, typed or uploaded. The same
 * fields are used in the portal and on the public signing page. Every way ends as a small JPEG on white paper, which
 * is what the signed PDF shows; the signing date is the server's, never the signer's.
 */
import { formatDate, FormField, FormText, useFormScope } from '@dashapp/platform-ui';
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
import { FilePick, Row } from './common.tsx';
import { IMAGE_TYPES, methodOf, type Signature } from './schemas.ts';

export const METHODS: SignMethod[] = ['draw', 'type', 'upload'];
const METHOD_LABELS: Record<SignMethod, string> = { draw: 'Draw', type: 'Type', upload: 'Upload' };
const WIDTH = 520;
const HEIGHT = 160;
const INK = '#111111';
const HAND = '"Segoe Script", "Brush Script MT", cursive';
const NO_CANVAS = 'Your browser could not make the signature image. Try another browser.';
const NO_IMAGE = 'This image could not be read. Choose another one.';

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

/** What the signature fields of a form start with. */
export const signatureStart = (name: string, designation = '') => ({
  fullName: name, designation, initials: initialsOf(name), signature: { method: 'draw', typed: '', drawn: false, upload: null } as Signature,
});

export type Pad = RefObject<HTMLCanvasElement | null>;

/** The signature as an image; `pad` is the canvas of `SignatureFields`. */
export function pictureOf(signature: Signature, method: SignMethod, pad: Pad): Promise<File> {
  if (method === 'upload') return uploadedOnPaper(signature.upload as File);
  if (method === 'type') return typedOnPaper(signature.typed.trim());
  // The draw tab is showing, so its canvas is mounted.
  return onPaper((pen) => pen.drawImage(pad.current as HTMLCanvasElement, 0, 0));
}

/** The fields of `signatureSchema`. */
export function SignatureFields({ methods, pad }: Readonly<{ methods: SignMethod[]; pad: Pad }>) {
  const form = useFormScope();
  return (
    <>
      <Row>
        <FormText name="fullName" label="Full name" autoComplete="name" />
        <FormText name="designation" label="Designation" autoComplete="organization-title" />
      </Row>
      <Row>
        <FormText name="initials" label="Initials" />
        <TextField label="Signing date" value={formatDate(new Date().toISOString().slice(0, 10))} disabled helperText="Set by the server when you sign" fullWidth />
      </Row>
      <Typography variant="subtitle2">Signature</Typography>
      <FormField<Signature> name="signature">
        {({ value, onChange, error }) => {
          const method = methodOf(value, methods);
          return (
            <>
              <Tabs
                value={method} aria-label="How to sign"
                // The drawing goes with its canvas.
                onChange={(_, next: SignMethod) => { form.setValue('signature', { ...value, method: next, drawn: false }); form.clearErrors('signature'); }}
              >
                {methods.map((m) => <Tab key={m} value={m} label={METHOD_LABELS[m]} />)}
              </Tabs>
              {method === 'draw' && <DrawPad canvasRef={pad} onDrawn={(drawn) => onChange({ ...value, drawn })} />}
              {method === 'type' && (
                <>
                  <TextField label="Type your signature" placeholder={form.watch('fullName') || 'Your name'} value={value.typed} onChange={(e) => onChange({ ...value, typed: e.target.value })} fullWidth />
                  {value.typed.trim() && (
                    <Box aria-hidden sx={{ fontFamily: HAND, fontStyle: 'italic', fontSize: 40, color: INK, bgcolor: 'common.white', border: 1, borderColor: 'divider', borderRadius: 1, px: 2, py: 1, overflowWrap: 'anywhere' }}>{value.typed}</Box>
                  )}
                </>
              )}
              {method === 'upload' && (
                <Stack spacing={1}>
                  <Box><FilePick label="Choose image" name="Signature image" accept={IMAGE_TYPES.join(',')} onPick={(upload) => onChange({ ...value, upload })} /></Box>
                  <Typography variant="caption" color="text.secondary">{value.upload ? value.upload.name : 'PNG, JPEG or WebP, at most 5 MB.'}</Typography>
                  {value.upload && <Preview file={value.upload} />}
                </Stack>
              )}
              {error && <Alert severity="error">{error}</Alert>}
            </>
          );
        }}
      </FormField>
    </>
  );
}
