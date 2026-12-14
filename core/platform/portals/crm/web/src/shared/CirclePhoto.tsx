/**
 * A profile photo with a circle crop (Duncit's `ImageUploadField` with `cropShape="round"`): pick a PNG or JPEG, move
 * and zoom it inside the circle, and the square crop is uploaded as the photo. The photo shows as a circle; Change
 * and Remove sit under it. Built here because the shared UI has no crop step.
 */
import { fileUrl, uploadFile, type FileValue } from '@dashapp/platform-ui';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormHelperText from '@mui/material/FormHelperText';
import LinearProgress from '@mui/material/LinearProgress';
import Slider from '@mui/material/Slider';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState, type PointerEvent } from 'react';

/** The crop's side in pixels, as uploaded. */
export const CROP_SIZE = 512;
/** The frame shown in the dialog. */
const FRAME = 280;
export const PHOTO_TYPES = ['image/png', 'image/jpeg'];
export const PHOTO_MAX_MB = 8;

export type Crop = { zoom: number; x: number; y: number };

/** Why a file cannot be the photo, or null when it can. */
export function photoProblem(file: Pick<File, 'type' | 'size'>): string | null {
  if (!PHOTO_TYPES.includes(file.type)) return 'Pick a PNG or JPEG image';
  if (file.size > PHOTO_MAX_MB * 1024 * 1024) return `The image is larger than ${PHOTO_MAX_MB} MB`;
  return null;
}

/**
 * The source rectangle of the crop: the image covers the frame at zoom 1 (its short side fills it), `zoom` enlarges it
 * and the offset (in frame pixels) moves it, kept so the frame is never left empty.
 */
export function cropRect(width: number, height: number, crop: Crop, frame = FRAME): { sx: number; sy: number; side: number; x: number; y: number } {
  const zoom = Math.max(1, crop.zoom);
  const side = Math.min(width, height) / zoom;
  const scale = side / frame;
  const maxX = (width - side) / 2;
  const maxY = (height - side) / 2;
  const sx = Math.min(Math.max((width - side) / 2 - crop.x * scale, 0), 2 * maxX);
  const sy = Math.min(Math.max((height - side) / 2 - crop.y * scale, 0), 2 * maxY);
  return { sx, sy, side, x: ((width - side) / 2 - sx) / scale, y: ((height - side) / 2 - sy) / scale };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The image could not be read'));
    img.src = url;
  });
}

/** Draws the crop to a square canvas and answers it as a file named like the original. */
async function cropToFile(img: HTMLImageElement, crop: Crop, name: string, type: string): Promise<File> {
  const r = cropRect(img.naturalWidth, img.naturalHeight, crop);
  const canvas = document.createElement('canvas');
  canvas.width = CROP_SIZE;
  canvas.height = CROP_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot crop images');
  ctx.drawImage(img, r.sx, r.sy, r.side, r.side, 0, 0, CROP_SIZE, CROP_SIZE);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
  if (!blob) throw new Error('The image could not be cropped');
  return new File([blob], name, { type });
}

/** The crop dialog: drag to move, slide to zoom, inside a circle. */
export function CropDialog({ file, onCancel, onDone }: Readonly<{ file: File; onCancel: () => void; onDone: (cropped: File) => void }>) {
  const [url] = useState(() => URL.createObjectURL(file));
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; start: Crop } | null>(null);
  useEffect(() => {
    let live = true;
    loadImage(url).then((i) => live && setImg(i), (e: Error) => live && setError(e.message));
    return () => {
      live = false;
      URL.revokeObjectURL(url);
    };
  }, [url]);
  const rect = img ? cropRect(img.naturalWidth, img.naturalHeight, crop) : null;
  const shown = img && rect ? FRAME / rect.side : 1;
  const down = (e: PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, start: crop };
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || !img) return;
    const next = { ...d.start, x: d.start.x + (e.clientX - d.x), y: d.start.y + (e.clientY - d.y) };
    const r = cropRect(img.naturalWidth, img.naturalHeight, next);
    setCrop({ ...next, x: r.x, y: r.y });
  };
  const save = async () => {
    try {
      onDone(await cropToFile(img!, crop, file.name, file.type));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The image could not be cropped');
    }
  };
  return (
    <Dialog open onClose={onCancel} aria-labelledby="crop-title">
      <DialogTitle id="crop-title">Crop photo</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ alignItems: 'center' }}>
          <Typography variant="body2" color="text.secondary">Drag the photo to move it and use the slider to zoom.</Typography>
          <Stack
            role="img"
            aria-label="Photo crop preview"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={() => { drag.current = null; }}
            sx={{ width: FRAME, height: FRAME, position: 'relative', overflow: 'hidden', borderRadius: 1, bgcolor: 'action.hover', cursor: 'grab', touchAction: 'none' }}
          >
            {img && rect && (
              <img
                src={url}
                alt=""
                draggable={false}
                style={{ position: 'absolute', left: -rect.sx * shown, top: -rect.sy * shown, width: img.naturalWidth * shown, height: img.naturalHeight * shown, maxWidth: 'none', userSelect: 'none' }}
              />
            )}
            <Stack aria-hidden sx={{ position: 'absolute', inset: 0, borderRadius: '50%', boxShadow: '0 0 0 9999px rgba(0,0,0,0.5)', pointerEvents: 'none' }} />
          </Stack>
          <Slider
            aria-label="Zoom"
            min={1}
            max={4}
            step={0.05}
            value={crop.zoom}
            onChange={(_, v) => {
              const zoom = v as number;
              if (!img) return setCrop((c) => ({ ...c, zoom }));
              const r = cropRect(img.naturalWidth, img.naturalHeight, { ...crop, zoom });
              setCrop({ zoom, x: r.x, y: r.y });
            }}
            sx={{ width: FRAME }}
          />
          {error && <FormHelperText error>{error}</FormHelperText>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="contained" onClick={() => void save()} disabled={!img}>Use photo</Button>
      </DialogActions>
    </Dialog>
  );
}

type Props = Readonly<{
  org: string;
  label: string;
  value: FileValue | null;
  onChange: (value: FileValue | null) => void;
  /** Where the server checks the upload: the leads module's photo field. */
  target?: { module: string; field: string };
  error?: string;
}>;

/** The photo field: a circle preview, Upload (or Change) through the crop dialog, and Remove. */
export function CirclePhotoField({ org, label, value, onChange, target = { module: 'leads', field: 'photo' }, error }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const pick = (file: File | undefined) => {
    if (!file) return;
    const p = photoProblem(file);
    setProblem(p);
    if (!p) setPicked(file);
  };
  const upload = async (file: File) => {
    setPicked(null);
    setProgress(0);
    try {
      onChange(await uploadFile(org, file, target, setProgress));
      setProblem(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Uploading failed');
    } finally {
      setProgress(null);
    }
  };
  const shownError = problem ?? error;
  return (
    <Stack spacing={1}>
      <Typography variant="subtitle2">{label}</Typography>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
        <Avatar src={value ? fileUrl(org, value.id) : undefined} alt={value ? label : undefined} sx={{ width: 72, height: 72 }} />
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" size="small" onClick={() => input.current?.click()} disabled={progress !== null}>{value ? 'Change photo' : 'Upload photo'}</Button>
          {value && <Button size="small" color="error" onClick={() => onChange(null)} disabled={progress !== null}>Remove</Button>}
        </Stack>
        <input
          ref={input}
          type="file"
          hidden
          accept={PHOTO_TYPES.join(',')}
          aria-label={`${label} file`}
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </Stack>
      {progress !== null && <LinearProgress variant="determinate" value={Math.round(progress * 100)} aria-label="Upload progress" />}
      <FormHelperText error={Boolean(shownError)}>{shownError ?? `PNG or JPEG, up to ${PHOTO_MAX_MB} MB. You crop it to a circle before it uploads.`}</FormHelperText>
      {picked && <CropDialog file={picked} onCancel={() => setPicked(null)} onDone={(f) => void upload(f)} />}
    </Stack>
  );
}
