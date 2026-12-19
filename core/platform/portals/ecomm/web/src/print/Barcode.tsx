/** A barcode with its text under it; only the text where the code cannot hold it. */
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { code128 } from './code128.ts';

export function Barcode({ text, height = 40 }: Readonly<{ text: string; height?: number }>) {
  const code = code128(text);
  return (
    <Box sx={{ textAlign: 'center', minWidth: 0 }}>
      {code && (
        // Always black on white: a scanner reads the contrast.
        <Box component="svg" role="img" aria-label={`Barcode of ${text}`} viewBox={`0 0 ${code.width} ${height}`} preserveAspectRatio="none" shapeRendering="crispEdges"
          sx={{ display: 'block', width: '100%', maxWidth: code.width * 2, height, mx: 'auto', bgcolor: '#fff' }}>
          {code.bars.map((b) => <rect key={b.x} x={b.x} y={0} width={b.width} height={height} fill="#000" />)}
        </Box>
      )}
      <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>{text}</Typography>
    </Box>
  );
}
