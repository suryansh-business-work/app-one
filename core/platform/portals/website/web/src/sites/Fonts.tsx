/** The fonts of a design system: well-known Google fonts to pick from, and the organization's own font files. */
import { ApiError, errorMessage, orgApi, request, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { siteApi, type OwnFont } from '../api.ts';
import { day, Loaded, useAct, useSite } from '../common.tsx';

const KINDS = [
  ['sans-serif', 'Sans serif', 'Inter, Roboto, Open Sans, Montserrat, Poppins, Lato, Noto Sans, Raleway, Nunito, Work Sans, DM Sans, Manrope, Outfit, Figtree, Plus Jakarta Sans, Rubik, Mulish, Urbanist, Sora, Space Grotesk, Barlow, Karla, Quicksand, Oswald, Source Sans 3, IBM Plex Sans, Public Sans, Lexend'],
  ['serif', 'Serif', 'Merriweather, Playfair Display, Lora, PT Serif, Noto Serif, Libre Baskerville, Cormorant Garamond, EB Garamond, Bitter, Crimson Text, Source Serif 4, DM Serif Display, Fraunces, Spectral, Roboto Slab'],
  ['monospace', 'Same width', 'JetBrains Mono, Fira Code, IBM Plex Mono, Roboto Mono, Source Code Pro, Space Mono'],
  ['cursive', 'Handwriting', 'Caveat, Dancing Script, Pacifico, Satisfy, Great Vibes, Kalam'],
] as const;
const FAMILIES = KINDS.flatMap(([fallback, kind, names]) => names.split(', ').map((name) => ({ name, kind, fallback })));
const byName = new Map<string, (typeof FAMILIES)[number]>(FAMILIES.map((f) => [f.name, f]));

/** A font's name: one from the list, or any other name Google Fonts has. `fallback` is known for those in the list. */
export function FamilyField({ value, error, disabled, onChange }: Readonly<{ value: string; error?: string; disabled: boolean; onChange: (family: string, fallback?: string) => void }>) {
  return (
    <Autocomplete freeSolo disableClearable fullWidth size="small" options={FAMILIES.map((f) => f.name)} groupBy={(name) => byName.get(name)!.kind} value={value} inputValue={value} disabled={disabled}
      onInputChange={(_, v) => onChange(v, byName.get(v)?.fallback)}
      renderInput={(params) => <TextField {...params} label="Family" error={!!error} helperText={error} />} />
  );
}

/** Sends a font file as it is (a JSON request would grow it by a third). */
async function upload(org: string, file: File): Promise<OwnFont> {
  const answer = await fetch(`${orgApi(org)}/fonts?name=${encodeURIComponent(file.name)}`, {
    method: 'POST', credentials: 'same-origin', headers: { 'x-portal-request': '1', 'content-type': 'font/woff2' }, body: file,
  });
  const body = await answer.json() as OwnFont & { error: string; fields?: Record<string, string> };
  if (!answer.ok) throw new ApiError(answer.status, body.fields?.font ?? body.error);
  return body;
}

/** Font files the organization brought itself; `onUse` puts one into this design system. */
export function OwnFonts({ canEdit, onUse }: Readonly<{ canEdit: boolean; onUse: (font: OwnFont) => void }>) {
  const { org } = useSite();
  const act = useAct();
  const state = useApi<{ fonts: OwnFont[] }>(siteApi(org, 'fonts'));
  const picker = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const add = async (file: File) => {
    setBusy(true);
    setProblem(null);
    try {
      await upload(org, file);
      state.reload();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const remove = (f: OwnFont) => act(() => request(siteApi(org, `fonts/${encodeURIComponent(f.id)}`), { method: 'DELETE' }), {
    done: `${f.name} is deleted`,
    ask: { title: `Delete ${f.name}?`, message: 'Sites that use it show their fallback font instead.', confirmLabel: 'Delete', destructive: true },
  }).then((ok) => { if (ok) state.reload(); });
  return (
    <Stack spacing={1} component="section" aria-label="Own font files">
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
        <Typography variant="subtitle2" component="h3" sx={{ flexGrow: 1 }}>Own font files</Typography>
        {canEdit && <Button size="small" disabled={busy} onClick={() => picker.current!.click()}>{busy ? 'Uploading…' : 'Upload a font'}</Button>}
        <input ref={picker} type="file" hidden aria-label="Font file" accept=".woff2,.woff,.ttf,.otf"
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void add(file); }} />
      </Stack>
      {problem && <Alert severity="error">{problem}</Alert>}
      <Loaded state={state}>
        {({ fonts }) => fonts.length === 0 ? <Typography variant="body2" color="text.secondary">None yet. A WOFF2 file of at most 250 KB works best; every site of the organization can use it.</Typography> : (
          <List dense disablePadding aria-label="Own font files">
            {fonts.map((f) => (
              <ListItem key={f.id} disableGutters secondaryAction={canEdit && (
                <Stack direction="row">
                  <Button size="small" aria-label={`Use ${f.name}`} onClick={() => onUse(f)}>Use</Button>
                  <Button size="small" color="error" aria-label={`Delete ${f.name}`} onClick={() => void remove(f)}>Delete</Button>
                </Stack>
              )}>
                <ListItemText primary={f.name} secondary={`${Math.max(1, Math.round(f.size / 1024))} KB, added ${day(f.addedAt)} by ${f.addedBy}`} sx={{ pr: 12, overflowWrap: 'anywhere' }} />
              </ListItem>
            ))}
          </List>
        )}
      </Loaded>
    </Stack>
  );
}
