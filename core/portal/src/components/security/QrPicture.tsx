import { Box } from '@mui/material';
import { QR_SIZE, qrCode } from './qr.ts';

/** Black on white in both themes: that is what cameras read. The same key stands beside it as text. */
export function QrPicture({ text }: Readonly<{ text: string }>) {
  const d = qrCode(text).flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join('');
  return (
    <Box
      component="svg" viewBox={`0 0 ${QR_SIZE + 8} ${QR_SIZE + 8}`} role="img" aria-label="QR code for your authenticator app" shapeRendering="crispEdges"
      sx={{ display: 'block', width: '100%', maxWidth: 220, bgcolor: '#ffffff', borderRadius: 1, border: 1, borderColor: 'divider' }}
    >
      <path d={d} fill="#000000" />
    </Box>
  );
}
