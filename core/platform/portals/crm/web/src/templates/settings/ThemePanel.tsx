/**
 * Theme Configuration: colours (brand, text, surfaces), typography, spacing and shape, light and dark mode, with a
 * live preview of the starter 450 ms after the last change. Duncit's `ThemePanel` and `ThemePreview`.
 */
import { Card, ColorField, HEX_COLOR, HtmlPreview, notifyError, notifySuccess, SliderField, useConfirm, useDebounced, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';
import { previewTheme, resetTheme, saveTheme, type EmailSettingsView, type Rendered, type ThemeValues } from '../api.ts';

type ColorKey = { [K in keyof ThemeValues]: ThemeValues[K] extends string ? K : never }[keyof ThemeValues];

const COLOR_GROUPS: { title: string; fields: { key: ColorKey; label: string; hint: string }[] }[] = [
  { title: 'BRAND', fields: [
    { key: 'primaryColor', label: 'Buttons & links', hint: 'Buttons, links and highlights' },
    { key: 'accentColor', label: 'Accent', hint: 'The stripe above the header' },
  ] },
  { title: 'TEXT', fields: [
    { key: 'headingColor', label: 'Headings', hint: 'Titles and key values' },
    { key: 'textColor', label: 'Body text', hint: 'Paragraphs' },
    { key: 'mutedColor', label: 'Secondary text', hint: 'Captions, notes and the footer' },
  ] },
  { title: 'SURFACES', fields: [
    { key: 'backgroundColor', label: 'Page background', hint: 'Behind the card' },
    { key: 'cardColor', label: 'Card', hint: 'The email body' },
    { key: 'panelColor', label: 'Panels', hint: 'Highlighted boxes inside the card' },
    { key: 'borderColor', label: 'Borders', hint: 'Card edges and dividers' },
  ] },
];

const DARK: { key: ColorKey; label: string }[] = [
  { key: 'darkBackgroundColor', label: 'Dark page background' },
  { key: 'darkCardColor', label: 'Dark card' },
  { key: 'darkHeadingColor', label: 'Dark headings' },
  { key: 'darkTextColor', label: 'Dark body text' },
  { key: 'darkPrimaryColor', label: 'Dark buttons & links' },
];

const SHAPE_LABEL: Partial<Record<keyof ThemeValues, string>> = {
  baseFontSize: 'Body text size', contentPadding: 'Side padding', buttonRadius: 'Button corners', panelRadius: 'Panel corners',
};

/** Field problems of a theme, in the server's words. */
export function themeErrors(theme: ThemeValues, view: Pick<EmailSettingsView, 'ranges'>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const g of COLOR_GROUPS) for (const f of g.fields) if (!HEX_COLOR.test(theme[f.key])) errors[f.key] = 'Enter a hex colour like #D10F49';
  for (const f of DARK) if (!HEX_COLOR.test(theme[f.key])) errors[f.key] = 'Enter a hex colour like #D10F49';
  for (const r of view.ranges) {
    const n = theme[r.key] as number;
    if (!Number.isInteger(n) || n < r.min || n > r.max) errors[r.key] = `Use a whole number from ${r.min} to ${r.max}`;
  }
  return errors;
}

export function ThemePanel({ view, onSaved }: Readonly<{ view: EmailSettingsView; onSaved: () => Promise<void> }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [draft, setDraft] = useState<ThemeValues>(view.theme);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Rendered | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  useEffect(() => setDraft(view.theme), [view.theme]);

  const manage = view.canManage;
  const dirty = JSON.stringify(draft) !== JSON.stringify(view.theme);
  const errors = useMemo(() => themeErrors(draft, view), [draft, view]);
  const debounced = useDebounced(draft, 450);

  useEffect(() => {
    if (Object.keys(themeErrors(debounced, view)).length) return undefined;
    const ctl = new AbortController();
    previewTheme(org.slug, debounced, ctl.signal)
      .then((r) => { setPreview(r); setPreviewError(null); })
      .catch((e: unknown) => { if (!ctl.signal.aborted) setPreviewError(e instanceof Error ? e.message : 'The preview failed'); });
    return () => ctl.abort();
  }, [debounced, org.slug, view]);

  const set = <K extends keyof ThemeValues>(key: K, value: ThemeValues[K]) => setDraft({ ...draft, [key]: value });

  const save = async () => {
    if (Object.keys(errors).length) return;
    setBusy(true);
    try {
      await saveTheme(org.slug, draft);
      notifySuccess('Theme saved');
      await onSaved();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Saving failed');
    } finally {
      setBusy(false);
    }
  };

  /** Fills the form with the default tokens; nothing is saved until Save theme. */
  const defaults = () => setDraft(view.defaults);

  /** Clears the saved theme at once, after a confirm. */
  const reset = async () => {
    const yes = await confirm({ title: 'Reset the saved theme?', message: 'Every CRM email goes back to the default colours, fonts and shapes now.', confirmLabel: 'Reset theme', destructive: true });
    if (!yes) return;
    setBusy(true);
    try {
      await resetTheme(org.slug);
      notifySuccess('Theme reset to the defaults.');
      await onSaved();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Resetting failed');
    } finally {
      setBusy(false);
    }
  };

  const fontSelect = (key: 'headingFont' | 'bodyFont', label: string) => (
    <TextField size="small" select label={label} value={draft[key]} disabled={!manage} onChange={(e) => set(key, e.target.value)}>
      {view.fonts.map((f) => <MenuItem key={f.key} value={f.key} sx={{ fontFamily: f.stack }}>{f.label}</MenuItem>)}
    </TextField>
  );

  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        The theme is applied when an email is rendered, so it reaches every template, the preview, test sends and lead emails at once.
      </Typography>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
        <Stack spacing={2}>
          <Card title="Colours">
            <Typography variant="caption" color="text.secondary">Light-mode colours. Keep text colours readable on the card colour.</Typography>
            {COLOR_GROUPS.map((g) => (
              <Box key={g.title} sx={{ mt: 1.5 }}>
                <Typography variant="overline" color="text.secondary">{g.title}</Typography>
                <Stack spacing={1.25}>
                  {g.fields.map((f) => <ColorField key={f.key} name={f.key} label={f.label} hint={errors[f.key] ?? f.hint} value={draft[f.key]} disabled={!manage} onChange={(v) => set(f.key, v)} />)}
                </Stack>
              </Box>
            ))}
          </Card>
          <Card title="Typography">
            <Typography variant="caption" color="text.secondary">Mail apps without web fonts fall back to a similar system font.</Typography>
            <Stack spacing={1.5} sx={{ mt: 1 }}>
              {fontSelect('headingFont', 'Heading font')}
              {fontSelect('bodyFont', 'Body font')}
              {view.ranges.filter((r) => r.key === 'baseFontSize').map((r) => (
                <SliderField key={r.key} label={SHAPE_LABEL[r.key] ?? r.label} value={draft[r.key] as number} min={r.min} max={r.max} disabled={!manage} onChange={(v) => set(r.key, v as never)} />
              ))}
            </Stack>
          </Card>
          <Card title="Spacing & shape">
            <Typography variant="caption" color="text.secondary">Side padding applies on wide screens; phones keep a narrower margin.</Typography>
            <Stack spacing={1.5} sx={{ mt: 1 }}>
              {view.ranges.filter((r) => r.key !== 'baseFontSize').map((r) => (
                <SliderField key={r.key} label={SHAPE_LABEL[r.key] ?? r.label} value={draft[r.key] as number} min={r.min} max={r.max} disabled={!manage} onChange={(v) => set(r.key, v as never)} />
              ))}
            </Stack>
          </Card>
          <Card title="Light & dark mode">
            <Typography variant="caption" color="text.secondary">Apple Mail, iOS Mail and Outlook for Mac can show a dark version. Gmail applies its own.</Typography>
            <RadioGroup aria-label="Colour mode" value={draft.colorMode} onChange={(e) => set('colorMode', e.target.value as ThemeValues['colorMode'])}>
              <FormControlLabel value="AUTO" disabled={!manage} control={<Radio />} label="Follow the reader's mail app (light or dark)" />
              <FormControlLabel value="LIGHT" disabled={!manage} control={<Radio />} label="Always light" />
            </RadioGroup>
            {draft.colorMode === 'LIGHT' ? (
              <Typography variant="body2" color="text.secondary">Emails stay light even when the reader uses dark mode.</Typography>
            ) : (
              <Stack spacing={1.25} sx={{ mt: 1 }}>
                {DARK.map((f) => <ColorField key={f.key} name={f.key} label={f.label} hint={errors[f.key]} value={draft[f.key]} disabled={!manage} onChange={(v) => set(f.key, v)} />)}
              </Stack>
            )}
          </Card>
          {manage && (
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
              {!view.isDefaultTheme && <Button color="error" disabled={busy} onClick={() => void reset()}>Reset saved theme</Button>}
              <Button color="inherit" disabled={busy || JSON.stringify(draft) === JSON.stringify(view.defaults)} onClick={defaults}>Use defaults</Button>
              <Button variant="contained" disabled={!dirty || busy || Object.keys(errors).length > 0} onClick={() => void save()}>{busy ? 'Saving…' : 'Save theme'}</Button>
            </Stack>
          )}
        </Stack>
        <Box sx={{ position: { lg: 'sticky' }, top: { lg: 16 } }}>
          <Card title="Live preview">
            <HtmlPreview html={preview?.html ?? ''} title="Starter email" loading={!preview && !previewError} error={previewError} height={720} />
          </Card>
        </Box>
      </Box>
    </Stack>
  );
}
