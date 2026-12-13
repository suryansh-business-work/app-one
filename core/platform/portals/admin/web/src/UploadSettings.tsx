/**
 * Upload settings: for each surface (the portals, the mobile app, the web app) the largest files allowed, the
 * formats accepted, how images and videos are compressed, and the crop presets people choose from.
 */
import { Card, check, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Close from '@mui/icons-material/Close';
import { useState } from 'react';
import { saveUploads, uploadsPath, type CropPreset, type UploadsAnswer, type UploadSettings as Settings } from './api.ts';
import { Loading, Problem, ReadOnly, text, useManager } from './common.tsx';
import { uploadSchema } from './schemas.ts';

export const SURFACES: Record<string, string> = { portals: 'Portals', mobile: 'Mobile app', web: 'Web app' };

/** "jpg, PNG ,webp" → ["jpg", "png", "webp"]: lower case, no dots, no repeats. */
export function formats(raw: string): string[] {
  return [...new Set(raw.split(/[\s,]+/).map((f) => f.trim().replace(/^\./, '').toLowerCase()).filter(Boolean))];
}

/** "Banner 2" → "BANNER_2". */
export const presetKey = (label: string) => label.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

export function UploadSettings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const all = useApi<{ items: UploadsAnswer[] }>(uploadsPath(org.slug));
  const [surface, setSurface] = useState('portals');
  if (all.loading && !all.data) return <Loading />;
  if (all.error && !all.data) return <Problem error={all.error} retry={all.reload} />;
  const current = all.data?.items.find((i) => i.surface === surface);

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What people may upload on each surface, and how the files are prepared." />
      <Tabs value={surface} onChange={(_, s: string) => setSurface(s)} aria-label="Surface">
        {(all.data?.items ?? []).map((i) => <Tab key={i.surface} value={i.surface} label={SURFACES[i.surface] ?? i.surface} />)}
      </Tabs>
      {current && <SurfaceForm key={`${current.surface}-${current.version ?? 0}`} answer={current} />}
    </Stack>
  );
}

type Draft = Omit<Settings, 'name' | 'surface' | 'maxImageMb' | 'maxVideoMb' | 'imageQuality' | 'imageMaxDimension' | 'videoCrf' | 'videoMaxHeight' | 'imageFormats' | 'videoFormats'> & {
  maxImageMb: string; maxVideoMb: string; imageQuality: string; imageMaxDimension: string; videoCrf: string; videoMaxHeight: string;
  imageFormats: string; videoFormats: string;
};
const NUMBERS = ['maxImageMb', 'maxVideoMb', 'imageQuality', 'imageMaxDimension', 'videoCrf', 'videoMaxHeight'] as const;

function SurfaceForm({ answer }: Readonly<{ answer: UploadsAnswer }>) {
  const { org } = usePortal();
  const manager = useManager();
  const s = answer.settings;
  const [version, setVersion] = useState(answer.version);
  const [draft, setDraft] = useState<Draft>({
    ...s,
    maxImageMb: String(s.maxImageMb), maxVideoMb: String(s.maxVideoMb), imageQuality: String(s.imageQuality),
    imageMaxDimension: String(s.imageMaxDimension), videoCrf: String(s.videoCrf), videoMaxHeight: String(s.videoMaxHeight),
    imageFormats: s.imageFormats.join(', '), videoFormats: s.videoFormats.join(', '),
  });
  const [newPreset, setNewPreset] = useState({ label: '', width: '', height: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const change = (patch: Partial<Draft>) => {
    setSaved(false);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const num = (key: (typeof NUMBERS)[number], label: string, unit?: string) => (
    <TextField
      label={label}
      value={draft[key]}
      onChange={text((v) => change({ [key]: v }))}
      error={Boolean(errors[key])}
      helperText={errors[key] ?? unit}
      size="small"
      fullWidth
      disabled={!manager}
      slotProps={{ htmlInput: { inputMode: 'numeric' } }}
    />
  );
  const toggle = (key: 'imageCompression' | 'videoCompression' | 'imageReview', label: string) => (
    <FormControlLabel label={label} control={<Switch checked={draft[key]} disabled={!manager} onChange={(e) => change({ [key]: e.target.checked })} />} />
  );
  const setPresets = (cropPresets: CropPreset[]) => change({ cropPresets });

  const addPreset = () => {
    const key = presetKey(newPreset.label);
    const width = Number(newPreset.width);
    const height = Number(newPreset.height);
    if (!key) return setErrors((e) => ({ ...e, preset: 'Name the preset' }));
    if (draft.cropPresets.some((p) => p.key === key)) return setErrors((e) => ({ ...e, preset: 'A preset with that name already exists' }));
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 8192 || height > 8192) {
      return setErrors((e) => ({ ...e, preset: 'Width and height are whole pixels from 1 to 8192' }));
    }
    setErrors((e) => ({ ...e, preset: '' }));
    setPresets([...draft.cropPresets, { key, label: newPreset.label.trim(), width, height, enabled: true }]);
    setNewPreset({ label: '', width: '', height: '' });
  };

  const save = async () => {
    setProblem(null);
    const input = {
      ...draft,
      ...Object.fromEntries(NUMBERS.map((k) => [k, draft[k].trim() === '' ? Number.NaN : Number(draft[k])])),
      imageFormats: formats(draft.imageFormats),
      videoFormats: formats(draft.videoFormats),
    };
    const checked = check(uploadSchema, input);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    setBusy(true);
    try {
      const out = await saveUploads(org.slug, answer.surface, checked.value, version);
      setVersion(out.version);
      setSaved(true);
    } catch (error) {
      const fields = (error as { fields?: Record<string, string> }).fields;
      if (fields && Object.keys(fields).length) setErrors(fields);
      setProblem(error instanceof Error ? error.message : 'Saving failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      {!manager && <ReadOnly />}
      {problem && <Alert severity="error">{problem}</Alert>}
      {saved && <Alert severity="success">Upload settings saved.</Alert>}
      <Card title="Images">
        <Stack spacing={1.5}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {num('maxImageMb', 'Largest image', 'MB, 1 to 100')}
            {num('imageQuality', 'Quality', '1 to 100')}
            {num('imageMaxDimension', 'Longest side', 'Pixels, 320 to 8192')}
          </Stack>
          <TextField label="Image formats" value={draft.imageFormats} onChange={text((v) => change({ imageFormats: v }))} error={Boolean(errors.imageFormats)} helperText={errors.imageFormats ?? 'Separated by commas, e.g. jpg, png, webp'} size="small" fullWidth disabled={!manager} />
          <Stack direction="row" spacing={2}>
            {toggle('imageCompression', 'Compress images')}
            {toggle('imageReview', 'Review before upload')}
          </Stack>
        </Stack>
      </Card>
      <Card title="Videos">
        <Stack spacing={1.5}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {num('maxVideoMb', 'Largest video', 'MB, 1 to 500')}
            {num('videoCrf', 'Compression level (CRF)', '18 (best) to 40 (smallest)')}
            {num('videoMaxHeight', 'Tallest frame', 'Pixels, 240 to 4320')}
          </Stack>
          <TextField label="Video formats" value={draft.videoFormats} onChange={text((v) => change({ videoFormats: v }))} error={Boolean(errors.videoFormats)} helperText={errors.videoFormats ?? 'Separated by commas, e.g. mp4, mov'} size="small" fullWidth disabled={!manager} />
          {toggle('videoCompression', 'Compress videos')}
        </Stack>
      </Card>
      <Card title="Crop presets">
        <Stack spacing={1.5}>
          <TextField select label="Default crop" value={draft.defaultCrop} onChange={text((v) => change({ defaultCrop: v }))} error={Boolean(errors.defaultCrop)} helperText={errors.defaultCrop} size="small" sx={{ maxWidth: 320 }} disabled={!manager}>
            {draft.cropPresets.map((p) => <MenuItem key={p.key} value={p.key}>{p.label}</MenuItem>)}
          </TextField>
          <Table size="small" aria-label="Crop presets">
            <TableHead>
              <TableRow>
                <TableCell>Preset</TableCell>
                <TableCell align="right">Size</TableCell>
                <TableCell align="center">On</TableCell>
                {manager && <TableCell />}
              </TableRow>
            </TableHead>
            <TableBody>
              {draft.cropPresets.map((p, i) => (
                <TableRow key={p.key}>
                  <TableCell>{p.label}</TableCell>
                  <TableCell align="right">{p.width && p.height ? `${p.width} × ${p.height}` : 'Original'}</TableCell>
                  <TableCell align="center">
                    <Switch size="small" checked={p.enabled} disabled={!manager} slotProps={{ input: { 'aria-label': `${p.label} on` } }} onChange={(e) => setPresets(draft.cropPresets.map((q, j) => (j === i ? { ...q, enabled: e.target.checked } : q)))} />
                  </TableCell>
                  {manager && (
                    <TableCell align="right">
                      <IconButton size="small" aria-label={`Remove ${p.label}`} disabled={p.key === draft.defaultCrop} onClick={() => setPresets(draft.cropPresets.filter((_, j) => j !== i))}>
                        <Close fontSize="small" />
                      </IconButton>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {manager && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'flex-start' } }}>
              <TextField label="New preset" value={newPreset.label} onChange={text((label) => setNewPreset((n) => ({ ...n, label })))} error={Boolean(errors.preset)} helperText={errors.preset} size="small" />
              <TextField label="Width" value={newPreset.width} onChange={text((width) => setNewPreset((n) => ({ ...n, width })))} size="small" sx={{ maxWidth: 120 }} />
              <TextField label="Height" value={newPreset.height} onChange={text((height) => setNewPreset((n) => ({ ...n, height })))} size="small" sx={{ maxWidth: 120 }} />
              <Button color="inherit" variant="outlined" onClick={addPreset}>Add preset</Button>
            </Stack>
          )}
        </Stack>
      </Card>
      {manager && (
        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
          <Button variant="contained" color="inherit" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save upload settings'}</Button>
        </Stack>
      )}
    </Stack>
  );
}
