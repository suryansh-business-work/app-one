/**
 * Theme Configuration: colours (brand, text, surfaces), typography, spacing and shape, light and dark mode, with a
 * live preview of the starter 450 ms after the last change.
 */
import {
  Card, Form, FormColor, FormField, FormRadio, FormSelect, FormSubmit, HtmlPreview, notifyError, notifySuccess, SliderField, useConfirm, useDebounced, usePortal, useSchemaForm,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';
import { themeSchema } from '../../schemas.ts';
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

export function ThemePanel({ view, onSaved }: Readonly<{ view: EmailSettingsView; onSaved: () => Promise<void> }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Rendered | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const schema = useMemo(() => themeSchema(view), [view]);
  const form = useSchemaForm(schema, {
    defaultValues: view.theme,
    values: view.theme,
    onSubmit: async (values) => {
      await saveTheme(org.slug, values as unknown as ThemeValues);
      notifySuccess('Theme saved');
      await onSaved();
    },
  });

  const manage = view.canManage;
  // As text: the form answers with a new object on every render.
  const draft = JSON.stringify(form.watch());
  const debounced = useDebounced(draft, 450);

  useEffect(() => {
    const typed = JSON.parse(debounced) as ThemeValues;
    if (!schema.isValidSync(typed)) return undefined;
    const ctl = new AbortController();
    previewTheme(org.slug, typed, ctl.signal)
      .then((r) => { setPreview(r); setPreviewError(null); })
      .catch((e: unknown) => { if (!ctl.signal.aborted) setPreviewError(e instanceof Error ? e.message : 'The preview failed'); });
    return () => ctl.abort();
  }, [debounced, org.slug, schema]);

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

  const fontSelect = (name: 'headingFont' | 'bodyFont', label: string) => (
    <FormSelect name={name} size="small" label={label} disabled={!manage}>
      {view.fonts.map((f) => <MenuItem key={f.key} value={f.key} sx={{ fontFamily: f.stack }}>{f.label}</MenuItem>)}
    </FormSelect>
  );
  const slider = (r: EmailSettingsView['ranges'][number]) => (
    <FormField<number> key={r.key} name={r.key}>
      {({ value, onChange }) => <SliderField label={SHAPE_LABEL[r.key] ?? r.label} value={value} min={r.min} max={r.max} disabled={!manage} onChange={onChange} />}
    </FormField>
  );

  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        The theme is applied when an email is rendered, so it reaches every template, the preview, test sends and lead emails at once.
      </Typography>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
        <Form form={form} label="Theme">
          <Card title="Colours">
            <Typography variant="caption" color="text.secondary">Light-mode colours. Keep text colours readable on the card colour.</Typography>
            {COLOR_GROUPS.map((g) => (
              <Box key={g.title} sx={{ mt: 1.5 }}>
                <Typography variant="overline" color="text.secondary">{g.title}</Typography>
                <Stack spacing={1.25}>
                  {g.fields.map((f) => <FormColor key={f.key} name={f.key} label={f.label} hint={f.hint} disabled={!manage} />)}
                </Stack>
              </Box>
            ))}
          </Card>
          <Card title="Typography">
            <Typography variant="caption" color="text.secondary">Mail apps without web fonts fall back to a similar system font.</Typography>
            <Stack spacing={1.5} sx={{ mt: 1 }}>
              {fontSelect('headingFont', 'Heading font')}
              {fontSelect('bodyFont', 'Body font')}
              {view.ranges.filter((r) => r.key === 'baseFontSize').map(slider)}
            </Stack>
          </Card>
          <Card title="Spacing & shape">
            <Typography variant="caption" color="text.secondary">Side padding applies on wide screens; phones keep a narrower margin.</Typography>
            <Stack spacing={1.5} sx={{ mt: 1 }}>
              {view.ranges.filter((r) => r.key !== 'baseFontSize').map(slider)}
            </Stack>
          </Card>
          <Card title="Light & dark mode">
            <Typography variant="caption" color="text.secondary">Apple Mail, iOS Mail and Outlook for Mac can show a dark version. Gmail applies its own.</Typography>
            <FormRadio
              name="colorMode" label="Colour mode" disabled={!manage}
              options={[{ value: 'AUTO', label: "Follow the reader's mail app (light or dark)" }, { value: 'LIGHT', label: 'Always light' }]}
            />
            {form.watch('colorMode') === 'LIGHT' ? (
              <Typography variant="body2" color="text.secondary">Emails stay light even when the reader uses dark mode.</Typography>
            ) : (
              <Stack spacing={1.25} sx={{ mt: 1 }}>
                {DARK.map((f) => <FormColor key={f.key} name={f.key} label={f.label} disabled={!manage} />)}
              </Stack>
            )}
          </Card>
          {manage && (
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
              {!view.isDefaultTheme && <Button color="error" disabled={busy || form.busy} onClick={() => void reset()}>Reset saved theme</Button>}
              <Button color="inherit" disabled={busy || form.busy || draft === JSON.stringify(view.defaults)} onClick={() => form.reset(view.defaults, { keepDefaultValues: true })}>Use defaults</Button>
              <FormSubmit disabled={!form.changed || busy}>Save theme</FormSubmit>
            </Stack>
          )}
        </Form>
        <Box sx={{ position: { lg: 'sticky' }, top: { lg: 16 } }}>
          <Card title="Live preview">
            <HtmlPreview html={preview?.html ?? ''} title="Starter email" loading={!preview && !previewError} error={previewError} height={720} />
          </Card>
        </Box>
      </Box>
    </Stack>
  );
}
