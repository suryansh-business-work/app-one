import Upload from '@mui/icons-material/FileUploadOutlined';
import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { useRef, useState } from 'react';
import { api } from '../../api.ts';
import { LOGO_MAX_BYTES, LOGO_TYPES, OrgLogo, type Org } from './shared.tsx';

function toDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the file'));
    reader.readAsDataURL(file);
  });
}

/** Upload (PNG, JPEG or WebP up to 256 KB, previewed first) or remove the organization's logo. */
export function LogoCard({ org, onChanged }: Readonly<{ org: Org; onChanged: () => void }>) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (chosen: File | undefined) => {
    setError(null);
    if (input.current) input.current.value = '';
    if (!chosen) return;
    if (!LOGO_TYPES.includes(chosen.type)) return setError('Use a PNG, JPEG or WebP image.');
    if (chosen.size > LOGO_MAX_BYTES) return setError(`This image is ${Math.ceil(chosen.size / 1024)} KB; the limit is 256 KB.`);
    // A data: URL, because the page's CSP allows img-src 'self' data: (not blob:).
    try {
      setPreview(await toDataUrl(chosen));
      setFile(chosen);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read the file');
    }
  };

  const cancel = () => {
    setFile(null);
    setPreview(null);
  };

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      cancel();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change the logo');
    } finally {
      setBusy(false);
    }
  };

  const upload = (chosen: File) => run(async () => api(`/platform/orgs/${org.slug}/logo`, { method: 'PUT', body: { mime: chosen.type, data: (preview ?? await toDataUrl(chosen)).replace(/^data:[^,]*,/, '') } }));

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" component="h3" sx={{ mb: 1.5 }}>Logo</Typography>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
          <OrgLogo name={org.name} logoUrl={preview ?? org.logoUrl} size={64} />
          <Stack spacing={1} sx={{ minWidth: 0, flex: '1 1 160px' }}>
            <Typography variant="caption" color="text.secondary">
              {file ? `Preview of ${file.name} (${Math.ceil(file.size / 1024)} KB). Upload to use it.` : 'PNG, JPEG or WebP, up to 256 KB. Portals show it in their header.'}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
              {file ? (
                <>
                  <Button variant="contained" onClick={() => void upload(file)} disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</Button>
                  <Button variant="outlined" onClick={cancel} disabled={busy}>Cancel</Button>
                </>
              ) : (
                <>
                  <Button variant="outlined" startIcon={<Upload />} onClick={() => input.current?.click()} disabled={busy}>{org.hasLogo ? 'Replace' : 'Choose image'}</Button>
                  {org.hasLogo && (
                    <Button color="error" onClick={() => void run(() => api(`/platform/orgs/${org.slug}/logo`, { method: 'DELETE' }))} disabled={busy}>Remove logo</Button>
                  )}
                </>
              )}
            </Stack>
          </Stack>
        </Stack>
        <Box component="input" ref={input} type="file" accept={LOGO_TYPES.join(',')} hidden onChange={(event) => void pick((event.target as HTMLInputElement).files?.[0])} aria-label="Logo file" />
        {error && <Alert severity="error" sx={{ mt: 1.5 }}>{error}</Alert>}
      </CardContent>
    </Card>
  );
}
