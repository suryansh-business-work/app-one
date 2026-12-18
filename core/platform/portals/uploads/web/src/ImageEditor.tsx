/**
 * Turn, crop, resize, convert and compress a picture of the library, all in the browser. The result is saved as a new
 * version of the same file (the old one is kept) or as a copy.
 */
import { errorMessage, fileSize, FormDialog, notifySuccess, SliderField, useApi } from '@dashapp/platform-ui';
import RotateRight from '@mui/icons-material/RotateRight';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { contentUrl, libraryApi, useLibrary, type FileRow, type RulesView, type SavedFile } from './api.ts';
import { Select } from './FormBits.tsx';
import { cutOf, draw, nameFor, render, resultSize, turned, TYPES, WHOLE, type Edit } from './images.ts';
import { send, toLibrary } from './sender.ts';

const FREE = 'free';
const PREVIEW = 640;
const pct = (n: number) => Math.round(n * 100);

type Form = { turns: number; shape: string; zoom: number; tall: number; at: { x: number; y: number }; width: number; type: string; quality: number };

function Editor({ file, source, rules, onClose, onSaved }: Readonly<{ file: FileRow; source: ImageBitmap; rules: RulesView; onClose: () => void; onSaved: (id: string) => void }>) {
  const { org } = useLibrary();
  const presets = rules.presets.filter((p) => p.active);
  const quality = Number(rules.surfaces[0]!.values.imageQuality);
  const [form, setForm] = useState<Form>({ turns: 0, shape: '', zoom: 1, tall: 1, at: { x: 0.5, y: 0.5 }, width: source.width, type: file.mime, quality });
  const [copy, setCopy] = useState(false);
  const [result, setResult] = useState<{ blob: Blob } | { problem: string } | null>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const set = (change: Partial<Form>) => setForm((f) => ({ ...f, ...change }));

  const whole = turned(source, form.turns);
  const preset = presets.find((p) => p.id === form.shape);
  const edit = useMemo<Edit>(() => {
    const free = { w: form.zoom, h: form.tall, x: Math.min(Math.max(form.at.x - form.zoom / 2, 0), 1 - form.zoom), y: Math.min(Math.max(form.at.y - form.tall / 2, 0), 1 - form.tall) };
    const shaped = () => (preset ? cutOf(whole, preset.width / preset.height, form.zoom, form.at) : WHOLE);
    return { turns: form.turns, cut: form.shape === FREE ? free : shaped(), width: form.width, type: form.type, quality: form.quality };
  }, [form]);
  const cutWidth = Math.round(edit.cut.w * whole.width);
  const size = resultSize(source, edit);

  // The whole picture, small, with the cut drawn over it.
  useEffect(() => {
    try {
      draw(preview.current!, source, { turns: form.turns, cut: WHOLE, width: Math.min(PREVIEW, whole.width), type: 'image/png', quality: 100 });
    } catch (e) {
      setResult({ problem: errorMessage(e) });
    }
  }, [source, form.turns]);

  // What it will be, a moment after the last change.
  useEffect(() => {
    let live = true;
    setResult(null);
    const timer = setTimeout(() => {
      void render(source, edit)
        .then((blob) => ({ blob }), (e: unknown) => ({ problem: errorMessage(e) }))
        .then((next) => { if (live) setResult(next); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [source, edit]);

  const shapeTo = (shape: string) => {
    const p = presets.find((x) => x.id === shape);
    const most = p ? Math.round(cutOf(whole, p.width / p.height, 1, form.at).w * whole.width) : whole.width;
    set({ shape, zoom: 1, tall: 1, at: { x: 0.5, y: 0.5 }, width: p ? Math.min(p.width, most) : most });
  };
  const drag = (e: PointerEvent<HTMLElement>) => {
    if (!form.shape || e.buttons !== 1) return;
    const box = e.currentTarget.getBoundingClientRect();
    set({ at: { x: (e.clientX - box.left) / Math.max(box.width, 1), y: (e.clientY - box.top) / Math.max(box.height, 1) } });
  };
  const save = async () => {
    const blob = await render(source, edit);
    const name = nameFor(file.name, form.type);
    const about = copy
      ? { name: name.replace(/(\.\w+)$/, ' (edited)$1'), size: blob.size, folder: file.folder, visibility: file.visibility }
      : { name, size: blob.size, replace: file.id, edit: true };
    const saved = await send<SavedFile>(blob, toLibrary(org, about));
    notifySuccess(copy ? 'Saved as a copy.' : 'Saved as a new version.');
    onSaved(saved.id);
  };

  return (
    <FormDialog title={`Edit “${file.name}”`} submitLabel={copy ? 'Save a copy' : 'Save new version'} maxWidth="lg" onClose={onClose} onSubmit={save} disabled={!result || 'problem' in result}>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
        <Box sx={{ flex: 2, minWidth: 0, textAlign: 'center' }}>
          <Box
            data-testid="cut-area"
            onPointerDown={drag}
            onPointerMove={drag}
            sx={{ position: 'relative', display: 'inline-block', maxWidth: '100%', lineHeight: 0, overflow: 'hidden', touchAction: form.shape ? 'none' : 'auto', cursor: form.shape ? 'move' : 'default' }}
          >
            <Box component="canvas" ref={preview} role="img" aria-label={`Preview of ${file.name}`} sx={{ maxWidth: '100%', maxHeight: '60vh' }} />
            <Box
              data-testid="cut"
              sx={{ position: 'absolute', pointerEvents: 'none', border: '2px solid #fff', boxShadow: '0 0 0 9999px rgba(0,0,0,.5)' }}
              style={{ left: `${edit.cut.x * 100}%`, top: `${edit.cut.y * 100}%`, width: `${edit.cut.w * 100}%`, height: `${edit.cut.h * 100}%` }}
            />
          </Box>
          <Typography variant="body2" color="text.secondary" role="status" sx={{ mt: 1 }}>
            {size.width} × {size.height} pixels, {result && 'blob' in result ? `${fileSize(result.blob.size)} (now ${fileSize(file.size)})` : 'working it out…'}
          </Typography>
          {result && 'problem' in result && <Alert severity="error">{result.problem}</Alert>}
        </Box>
        <Stack spacing={1.5} sx={{ flex: 1, minWidth: 240 }}>
          <Button variant="outlined" color="inherit" startIcon={<RotateRight />} onClick={() => set({ turns: (form.turns + 1) % 4, shape: '', zoom: 1, tall: 1, width: whole.height })}>Turn right</Button>
          <Select label="Crop to" value={form.shape} onChange={shapeTo} choices={[{ value: '', label: 'Whole picture' }, { value: FREE, label: 'Free shape' }, ...presets.map((p) => ({ value: p.id, label: `${p.name} (${p.width} × ${p.height})` }))]} />
          {form.shape && (
            <>
              <Typography variant="caption" color="text.secondary">Drag on the picture to choose the part that stays, or use the sliders.</Typography>
              <SliderField label={form.shape === FREE ? 'Width of the part' : 'Size of the part'} value={pct(form.zoom)} min={5} max={100} unit="%" onChange={(v) => set({ zoom: v / 100, width: Math.max(1, Math.round((form.width * v) / pct(form.zoom))) })} />
              {form.shape === FREE && <SliderField label="Height of the part" value={pct(form.tall)} min={5} max={100} unit="%" onChange={(v) => set({ tall: v / 100 })} />}
              <SliderField label="From the left" value={pct(form.at.x)} min={0} max={100} unit="%" onChange={(v) => set({ at: { ...form.at, x: v / 100 } })} />
              <SliderField label="From the top" value={pct(form.at.y)} min={0} max={100} unit="%" onChange={(v) => set({ at: { ...form.at, y: v / 100 } })} />
            </>
          )}
          <TextField
            type="number"
            label="Width (pixels)"
            value={form.width}
            onChange={(e) => set({ width: Math.min(Math.max(1, Math.round(Number(e.target.value))), 8192) })}
            helperText={size.width > cutWidth ? `Wider than the picture (${cutWidth} pixels): it gets blurry.` : `The height follows: ${size.height} pixels.`}
          />
          <Select label="Save as" value={form.type} onChange={(type) => set({ type })} choices={TYPES} />
          {form.type !== 'image/png' && <SliderField label="Quality" value={form.quality} min={10} max={100} unit="%" hint="Lower is a smaller file." onChange={(q) => set({ quality: q })} />}
          <FormControlLabel control={<Switch checked={copy} onChange={(e) => setCopy(e.target.checked)} />} label="Save as a copy" />
        </Stack>
      </Stack>
    </FormDialog>
  );
}

/** Opens the picture, then the tools. */
export function ImageEditor({ file, onClose, onSaved }: Readonly<{ file: FileRow; onClose: () => void; onSaved: (id: string) => void }>) {
  const { org } = useLibrary();
  const rules = useApi<RulesView>(libraryApi(org, '/rules'));
  const [source, setSource] = useState<ImageBitmap | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    void fetch(contentUrl(org, file), { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('Not found'))))
      .then((blob) => createImageBitmap(blob))
      .then(setSource, () => setProblem('This picture could not be opened.'));
  }, [org, file]);
  const failed = problem || rules.error?.message;
  if (source && rules.data) return <Editor file={file} source={source} rules={rules.data} onClose={onClose} onSaved={onSaved} />;
  return (
    <FormDialog title={`Edit “${file.name}”`} onClose={onClose} onSubmit={onClose} disabled>
      {failed ? <Alert severity="error">{failed}</Alert> : <Typography role="status">Opening the picture…</Typography>}
    </FormDialog>
  );
}
