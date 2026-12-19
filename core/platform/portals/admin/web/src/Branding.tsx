/**
 * Branding: the organization's name, logos, colours for light and dark, font and contact links, with a preview of how
 * they look together and a warning for colours that are hard to read. One record per organization; it is created on
 * the first save.
 */
import { Card, check, errorMessage, fileUrl, SectionHeader, uploadFile, useApi, useChoices, usePortal, type FileValue } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { brandingPath, files, saveSettings, str, type SettingsAnswer } from './api.ts';
import { Loading, Problem, ReadOnly, text, useManager } from './common.tsx';
import { brandingSchema, HEX } from './schemas.ts';

/** Colours that go together and read well on both themes: a start, to change afterwards. */
export const PRESETS = [
  { name: 'Indigo', colours: { primaryColor: '#4338CA', accentColor: '#B45309', primaryColorDark: '#A5B4FC', accentColorDark: '#FCD34D' } },
  { name: 'Forest', colours: { primaryColor: '#166534', accentColor: '#9A3412', primaryColorDark: '#86EFAC', accentColorDark: '#FDBA74' } },
  { name: 'Ocean', colours: { primaryColor: '#075985', accentColor: '#0F766E', primaryColorDark: '#7DD3FC', accentColorDark: '#5EEAD4' } },
  { name: 'Rose', colours: { primaryColor: '#9F1239', accentColor: '#6B21A8', primaryColorDark: '#FDA4AF', accentColorDark: '#D8B4FE' } },
  { name: 'Slate', colours: { primaryColor: '#1E293B', accentColor: '#1D4ED8', primaryColorDark: '#CBD5E1', accentColorDark: '#93C5FD' } },
];
const MODES: Record<string, string> = { light: 'Light', dark: 'Dark', system: 'Follow the device' };
const IMAGES = [
  ['logo', 'Logo'],
  ['logoDark', 'Logo on dark'],
  ['favicon', 'Favicon'],
  ['loginBackground', 'Sign-in background'],
] as const;
type ImageKey = (typeof IMAGES)[number][0];

type Draft = {
  appName: string; tagline: string; primaryColor: string; accentColor: string; primaryColorDark: string; accentColorDark: string; colorMode: string; fontFamily: string;
  supportEmail: string; supportPhone: string; website: string; termsUrl: string; privacyUrl: string; emailFooter: string;
};
const KEYS: Array<keyof Draft> = ['appName', 'tagline', 'primaryColor', 'accentColor', 'primaryColorDark', 'accentColorDark', 'colorMode', 'fontFamily', 'supportEmail', 'supportPhone', 'website', 'termsUrl', 'privacyUrl', 'emailFooter'];

export function Branding({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const answer = useApi<SettingsAnswer>(brandingPath(org.slug));
  if (answer.loading && !answer.data) return <Loading />;
  if (answer.error && !answer.data) return <Problem error={answer.error} retry={answer.reload} />;
  return <BrandingForm key={answer.data?.record?.version ?? 0} title={title} answer={answer.data ?? { record: null }} />;
}

function BrandingForm({ title, answer }: Readonly<{ title: string; answer: SettingsAnswer }>) {
  const { org } = usePortal();
  const manager = useManager();
  const fonts = useChoices('branding', 'fontFamily');
  const [record, setRecord] = useState(answer.record);
  const [warnings, setWarnings] = useState(answer.warnings ?? []);
  const [dark, setDark] = useState(false);
  const v = record?.values ?? {};
  const [draft, setDraft] = useState<Draft>(() => {
    const d = Object.fromEntries(KEYS.map((k) => [k, str(v[k])])) as Draft;
    if (!record) d.appName = org.name;
    d.colorMode ||= 'system';
    d.fontFamily ||= 'inter';
    return d;
  });
  const [images, setImages] = useState<Record<ImageKey, FileValue | null>>(() =>
    Object.fromEntries(IMAGES.map(([k]) => [k, files(v[k])[0] ?? null])) as Record<ImageKey, FileValue | null>,
  );
  const [uploading, setUploading] = useState<ImageKey | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (key: keyof Draft) => text((value) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [key]: value }));
  });
  const field = (key: keyof Draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth disabled={!manager} {...extra} />
  );

  const upload = async (key: ImageKey, file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return setErrors((e) => ({ ...e, [key]: 'Upload an image' }));
    setUploading(key);
    try {
      const value = await uploadFile(org.slug, file, { module: 'branding', field: key });
      setImages((i) => ({ ...i, [key]: value }));
      setErrors((e) => ({ ...e, [key]: '' }));
      setSaved(false);
    } catch (error) {
      setErrors((e) => ({ ...e, [key]: error instanceof Error ? error.message : 'The upload failed' }));
    } finally {
      setUploading(null);
    }
  };

  const save = async () => {
    setProblem(null);
    const checked = check(brandingSchema, draft);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    setBusy(true);
    try {
      const out = await saveSettings(brandingPath(org.slug), { ...checked.value, ...images }, record?.version ?? null);
      setRecord(out.record);
      setWarnings(out.warnings ?? []);
      setSaved(true);
    } catch (error) {
      const fields = (error as { fields?: Record<string, string> }).fields;
      if (fields && Object.keys(fields).length) setErrors(fields);
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  // A dark colour that is not set is the light one.
  const colour = (light: string, darker: string, fallback: string) => [dark ? darker : '', light, fallback].find((c) => HEX.test(c))!;
  const primary = colour(draft.primaryColor, draft.primaryColorDark, '#1f2937');
  const accent = colour(draft.accentColor, draft.accentColorDark, primary);
  const onColour = dark ? '#121212' : '#fff';
  const pick = (colours: Partial<Draft>) => {
    setSaved(false);
    setDraft((d) => ({ ...d, ...colours }));
  };
  const logo = images.logo;

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="How the organization looks in its apps and emails."
        actions={manager && <Button variant="contained" color="inherit" disabled={busy || uploading !== null} onClick={() => void save()}>{busy ? 'Saving…' : 'Save branding'}</Button>}
      />
      {!manager && <ReadOnly />}
      {problem && <Alert severity="error">{problem}</Alert>}
      {saved && <Alert severity="success">Branding saved.</Alert>}
      {warnings.length > 0 && <Alert severity="warning">{warnings.map((w) => <div key={w}>{w}</div>)}</Alert>}
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: 'flex-start' }}>
        <Stack spacing={2} sx={{ flex: 1, width: '100%' }}>
          <Card title="Identity">
            <Stack spacing={1.5}>
              {field('appName', 'App name')}
              {field('tagline', 'Tagline')}
              <Stack direction="row" spacing={1}>
                <TextField select label="Font" value={draft.fontFamily} onChange={set('fontFamily')} size="small" fullWidth disabled={!manager}>
                  {fonts.offered(draft.fontFamily).map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
                </TextField>
                <TextField select label="Theme" value={draft.colorMode} onChange={set('colorMode')} size="small" fullWidth disabled={!manager}>
                  {Object.entries(MODES).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
                </TextField>
              </Stack>
            </Stack>
          </Card>
          <Card title="Colours">
            <Stack spacing={1.5}>
              {manager && (
                <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }} role="group" aria-label="Ready-made colours">
                  {PRESETS.map(({ name, colours }) => (
                    <Button key={name} size="small" variant="outlined" color="inherit" onClick={() => pick(colours)} startIcon={<Box component="span" sx={{ width: 14, height: 14, borderRadius: '50%', bgcolor: colours.primaryColor, border: 3, borderColor: colours.accentColor, boxSizing: 'content-box' }} />}>{name}</Button>
                  ))}
                </Stack>
              )}
              <Stack direction="row" spacing={1}>
                {field('primaryColor', 'Main colour', { placeholder: '#5B3DF5' })}
                {field('accentColor', 'Accent colour', { placeholder: '#F59E0B' })}
              </Stack>
              <Stack direction="row" spacing={1}>
                {field('primaryColorDark', 'Main colour, dark mode', { placeholder: '#A5B4FC' })}
                {field('accentColorDark', 'Accent colour, dark mode', { placeholder: '#FCD34D' })}
              </Stack>
              <Typography variant="caption" color="text.secondary">Without colours of its own, dark mode uses the light ones.</Typography>
            </Stack>
          </Card>
          <Card title="Images">
            <Stack spacing={1}>
              {IMAGES.map(([key, label]) => (
                <Stack key={key} spacing={0.5}>
                  <Button component="label" variant="outlined" color="inherit" disabled={!manager}>
                    {uploading === key ? 'Uploading…' : images[key] ? `${label}: ${images[key]!.name}` : `Upload ${label.toLowerCase()}`}
                    <input hidden type="file" accept="image/*" aria-label={label} onChange={(e) => void upload(key, e.target.files?.[0])} />
                  </Button>
                  {errors[key] && <Typography variant="caption" color="error">{errors[key]}</Typography>}
                </Stack>
              ))}
            </Stack>
          </Card>
          <Card title="Contact and links">
            <Stack spacing={1.5}>
              {field('supportEmail', 'Support email')}
              {field('supportPhone', 'Support phone')}
              {field('website', 'Website')}
              {field('termsUrl', 'Terms of service')}
              {field('privacyUrl', 'Privacy policy')}
              {field('emailFooter', 'Email footer', { multiline: true, minRows: 2 })}
            </Stack>
          </Card>
        </Stack>
        <Box sx={{ width: { xs: '100%', md: 320 }, position: { md: 'sticky' }, top: { md: 16 } }}>
          <Card title="Preview" action={<Button size="small" color="inherit" onClick={() => setDark((d) => !d)}>{dark ? 'Show light' : 'Show dark'}</Button>}>
            <Box
              aria-label="Preview"
              role="figure"
              sx={{ borderRadius: 2, overflow: 'hidden', border: 1, borderColor: 'divider', bgcolor: dark ? '#121212' : '#fff', fontFamily: draft.fontFamily === 'system' ? 'system-ui' : fonts.label(draft.fontFamily) }}
            >
              <Box sx={{ bgcolor: primary, color: onColour, p: 2 }}>
                {logo && <img src={fileUrl(org.slug, logo.id)} alt="" height={28} style={{ display: 'block', marginBottom: 8 }} />}
                <Typography sx={{ fontFamily: 'inherit', fontWeight: 700 }}>{draft.appName || 'App name'}</Typography>
                {draft.tagline && <Typography variant="caption" sx={{ fontFamily: 'inherit', color: 'inherit' }}>{draft.tagline}</Typography>}
              </Box>
              <Box sx={{ p: 2 }}>
                <Box component="span" sx={{ display: 'inline-block', px: 1.5, py: 0.5, borderRadius: 1, bgcolor: accent, color: onColour, fontSize: 13 }}>Get started</Box>
                {draft.emailFooter && <Typography variant="caption" component="p" sx={{ mt: 2, fontFamily: 'inherit', color: dark ? '#cfcfcf' : '#555' }}>{draft.emailFooter}</Typography>}
              </Box>
            </Box>
          </Card>
        </Box>
      </Stack>
    </Stack>
  );
}
