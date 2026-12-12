import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import PhotoCamera from '@mui/icons-material/PhotoCameraOutlined';
import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { useRef, useState, type ChangeEvent } from 'react';
import { api, type PublicUser } from '../../api.ts';
import { formatDate } from '../../dates.tsx';
import { UserAvatar } from '../UserAvatar.tsx';

const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const SIZE = 256;

/** Crops the image to a centered square and re-encodes it at 256 px, which also strips EXIF metadata such as location. */
async function toAvatarDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser cannot process images');
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bitmap.close();
  const webp = canvas.toDataURL('image/webp', 0.85);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85);
}

export function ProfileHeader({ user, onChanged }: Readonly<{ user: PublicUser; onChanged: (user: PublicUser) => void }>) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<PublicUser>) => {
    setBusy(true);
    setError(null);
    try {
      onChanged(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!ACCEPTED.includes(file.type)) return setError('Choose a PNG, JPEG or WebP image.');
    if (file.size > MAX_SOURCE_BYTES) return setError('Choose an image smaller than 10 MB.');
    void run(async () => api<PublicUser>('/profile/photo', { method: 'POST', body: { dataUrl: await toAvatarDataUrl(file) } }));
  };

  return (
    <Card>
      <CardContent>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
          <UserAvatar user={user} size={64} />
          <Box sx={{ flexGrow: 1 }}>
            <Typography variant="h5" component="h3" sx={{ fontWeight: 600 }}>{user.name}</Typography>
            <Typography color="text.secondary">{user.email}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              Member since {formatDate(user.createdAt)}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1}>
            <input ref={input} type="file" accept={ACCEPTED.join(',')} hidden onChange={onFile} aria-label="Choose profile photo" />
            <Button variant="contained" startIcon={<PhotoCamera />} onClick={() => input.current?.click()} disabled={busy}>
              {user.photoVersion ? 'Change photo' : 'Upload photo'}
            </Button>
            {user.photoVersion && (
              <Button variant="outlined" startIcon={<DeleteOutline />} onClick={() => void run(() => api<PublicUser>('/profile/photo', { method: 'DELETE' }))} disabled={busy}>
                Remove
              </Button>
            )}
          </Stack>
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
          PNG, JPEG or WebP. The photo is cropped to a square and resized to 256 px in your browser before upload.
        </Typography>
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </CardContent>
    </Card>
  );
}
