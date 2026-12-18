/**
 * What may be uploaded, per place: the portals, the mobile app, the website and upload links. This portal holds its own
 * uploads to them; every save is an event, so the other portals and apps can follow the same rules.
 */
import { Card, FormDialog, notifySuccess, Problem, request, SectionHeader, SliderField, UrlTabs, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { KINDS, libraryApi, useLibrary, type RulesView, type RuleValues, type SurfaceRules } from './api.ts';
import { Select } from './FormBits.tsx';

const HINTS: Record<string, string> = {
  portals: 'For people who are signed in, here and in the portals that follow these rules.',
  mobile: 'For the mobile app. This portal only keeps and announces them.',
  website: 'For people outside: the upload links here, and the website if it follows these rules.',
};
const COPIED = ['title', 'surface', 'storageLimitMb', 'trashDays', 'keepVersions'];

/** The options a field of the rules has in the portal's definition. */
function useOptions(key: string) {
  const { definition } = usePortal();
  return definition.modules.find((m) => m.id === 'upload-rules')!.fields.find((f) => f.key === key)!.options!;
}

function Formats({ kind, label, value, onChange, error, disabled }: Readonly<{ kind: string; label: string; value: string[]; onChange: (v: string[]) => void; error?: string; disabled: boolean }>) {
  const options = useOptions(`${kind}Formats`);
  return (
    <Box role="group" aria-label={`${label} formats`}>
      {options.map((o) => (
        <FormControlLabel
          key={o.value}
          label={o.label}
          disabled={disabled}
          control={<Checkbox size="small" checked={value.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...value, o.value] : value.filter((v) => v !== o.value))} />}
        />
      ))}
      {error && <Typography variant="caption" color="error" component="p">{error}</Typography>}
    </Box>
  );
}

function SurfaceForm({ rules, view, onSaved }: Readonly<{ rules: SurfaceRules; view: RulesView; onSaved: () => void }>) {
  const { org, admin } = useLibrary();
  const [values, setValues] = useState<RuleValues>(rules.values);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const shapes = useOptions('convertTo');
  const set = (key: string, value: unknown) => setValues((v) => ({ ...v, [key]: value }));
  const others = view.surfaces.filter((s) => s.surface !== rules.surface);
  const number = (key: string, label: string, hint?: string) => (
    <TextField type="number" size="small" label={label} value={values[key]} onChange={(e) => set(key, e.target.value === '' ? '' : Number(e.target.value))} error={Boolean(errors[key])} helperText={errors[key] ?? hint} disabled={!admin} sx={{ width: 240 }} />
  );
  return (
    <Stack spacing={2} component="section" aria-label={`Rules for ${rules.label}`}>
      <Typography variant="body2" color="text.secondary">{HINTS[rules.surface]}</Typography>
      <Card title="Sizes and formats">
        <Stack spacing={1.5}>
          {KINDS.map((k) => (
            <Stack key={k.value} direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: 'flex-start' }}>
              {number(`${k.value}MaxMb`, `${k.many}: largest file (MB)`, `At most ${view.ceilings[k.value]} MB. No formats ticked means none are taken.`)}
              <Formats kind={k.value} label={k.many} value={(values[`${k.value}Formats`] ?? []) as string[]} onChange={(v) => set(`${k.value}Formats`, v)} error={errors[`${k.value}Formats`]} disabled={!admin} />
            </Stack>
          ))}
        </Stack>
      </Card>
      <Card title="Pictures">
        <Stack spacing={1.5}>
          <FormControlLabel control={<Switch checked={Boolean(values.compressImages)} onChange={(e) => set('compressImages', e.target.checked)} disabled={!admin} />} label="Make pictures smaller before they are sent" />
          <Box sx={{ maxWidth: 360 }}><SliderField label="Picture quality" value={Number(values.imageQuality)} min={10} max={100} unit="%" hint="80% looks the same to most people and is much smaller." onChange={(v) => set('imageQuality', v)} disabled={!admin} /></Box>
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2 }}>
            {number('shrinkTo', 'Shrink to (pixels)', 'The longest side.')}
            {number('maxSide', 'Largest side taken (pixels)', 'A larger picture is refused.')}
            <Select label="Save pictures as" minWidth={220} value={String(values.convertTo)} onChange={(v) => set('convertTo', v)} choices={shapes} disabled={!admin} />
          </Stack>
        </Stack>
      </Card>
      {rules.surface === 'portals' && (
        <Card title="The library">
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2 }}>
            {number('keepVersions', 'Older versions kept', 'Per file, 0 to 20.')}
            {number('trashDays', 'Days in the trash', 'Then a file is deleted for good.')}
            {number('storageLimitMb', 'Space for the library (MB)', '0 means no limit.')}
          </Stack>
        </Card>
      )}
      {admin
        ? (
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
            <Button variant="contained" onClick={() => setSaving(true)}>Save rules</Button>
            {others.map((o) => <Button key={o.surface} color="inherit" onClick={() => setValues((v) => ({ ...o.values, ...Object.fromEntries(COPIED.map((k) => [k, v[k]])) }))}>Copy from {o.label}</Button>)}
          </Stack>
        )
        : <Alert severity="info">Only admins change the rules.</Alert>}
      {saving && (
        <FormDialog
          title={`Save the rules for ${rules.label}?`}
          description="New uploads follow them at once. Files that are already here stay as they are."
          submitLabel="Save rules"
          maxWidth="xs"
          onClose={() => setSaving(false)}
          onFieldErrors={setErrors}
          onSubmit={async () => {
            setErrors({});
            await request(libraryApi(org, `/rules/${rules.surface}`), { method: 'PUT', body: { values, version: rules.version || undefined } });
            notifySuccess('Upload rules saved.');
            setSaving(false);
            onSaved();
          }}
        >
          {null}
        </FormDialog>
      )}
    </Stack>
  );
}

export function Rules({ title }: Readonly<{ title: string }>) {
  const { org } = useLibrary();
  const rules = useApi<RulesView>(libraryApi(org, '/rules'));
  const view = rules.data;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Which files may be uploaded, how large they may be, and how pictures are made smaller." />
      {rules.error && <Problem error={rules.error} retry={rules.reload} />}
      {view && (
        <UrlTabs
          label="Where people upload"
          param="for"
          items={view.surfaces.map((s) => ({ value: s.surface, label: s.label, content: <SurfaceForm key={`${s.surface}-${s.version}`} rules={s} view={view} onSaved={rules.reload} /> }))}
        />
      )}
    </Stack>
  );
}
