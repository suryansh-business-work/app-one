import Close from '@mui/icons-material/Close';
import DesktopWindows from '@mui/icons-material/DesktopWindows';
import Fullscreen from '@mui/icons-material/Fullscreen';
import Smartphone from '@mui/icons-material/Smartphone';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { t } from '../i18n/texts.ts';
import { tokens } from '../theme.ts';

export type PreviewDevice = 'desktop' | 'phone';
export const PREVIEW_WIDTHS: Readonly<Record<PreviewDevice, number>> = { desktop: 640, phone: 375 };

/**
 * The document shown in the frame: links open in a new tab (a `<base target>`), and a page without a `<head>` gets
 * one so the base tag has a home.
 */
export function previewDocument(html: string): string {
  const base = '<base target="_blank">';
  // "<header>" is not a head.
  const head = /<head(?:\s[^>]*)?>/i;
  if (head.test(html)) return html.replace(head, (tag) => tag + base);
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${base}</head><body>${html}</body></html>`;
}

function Frame({ html, title, width, height }: Readonly<{ html: string; title: string; width: number | '100%'; height: number | string }>) {
  return (
    <Box sx={{ width, maxWidth: '100%', height, mx: 'auto', border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden', bgcolor: '#ffffff', transition: 'width 150ms' }}>
      {/* No scripts, forms or same-origin access: only links may open (in a new tab, outside the sandbox). */}
      <Box component="iframe" title={title} srcDoc={previewDocument(html)} sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer"
        sx={{ border: 0, width: '100%', height: '100%', display: 'block' }} />
    </Box>
  );
}

export type HtmlPreviewProps = Readonly<{
  /** The HTML to show (an email, a template). */
  html: string;
  title?: string;
  loading?: boolean;
  /** Shown instead of the preview (a render or compile error). */
  error?: string | null;
  height?: number;
  device?: PreviewDevice;
  onDeviceChange?: (device: PreviewDevice) => void;
}>;

/**
 * A safe preview of HTML in a sandboxed frame (no scripts run), at desktop (640px) or phone (375px) width, with a
 * full-screen view.
 */
export function HtmlPreview({ html, title = t('Preview'), loading, error, height = 520, device: deviceProp, onDeviceChange }: HtmlPreviewProps) {
  const [ownDevice, setOwnDevice] = useState<PreviewDevice>('desktop');
  const device = deviceProp ?? ownDevice;
  const [full, setFull] = useState(false);
  const setDevice = (next: PreviewDevice) => { setOwnDevice(next); onDeviceChange?.(next); };

  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 1 }}>
        <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>{title}</Typography>
        <ToggleButtonGroup exclusive size="small" value={device} onChange={(_, v: PreviewDevice | null) => v && setDevice(v)} aria-label={t('Preview width')}>
          <ToggleButton value="desktop" aria-label={t('Desktop width')}><DesktopWindows fontSize="small" /></ToggleButton>
          <ToggleButton value="phone" aria-label={t('Phone width')}><Smartphone fontSize="small" /></ToggleButton>
        </ToggleButtonGroup>
        <Tooltip title={t('Full screen')}><IconButton aria-label={t('Full screen preview')} onClick={() => setFull(true)} disabled={Boolean(error)}><Fullscreen fontSize="small" /></IconButton></Tooltip>
      </Stack>
      {loading && <LinearProgress aria-label={t('Rendering preview')} sx={{ mb: 0.5 }} />}
      {error ? <Alert severity="error">{error}</Alert> : (
        <Box sx={{ bgcolor: tokens.sunken, borderRadius: 1, p: { xs: 0.5, sm: 1.5 } }}>
          <Frame html={html} title={title} width={PREVIEW_WIDTHS[device]} height={height} />
        </Box>
      )}
      <Dialog fullScreen open={full} onClose={() => setFull(false)} aria-labelledby="html-preview-full-title">
        <DialogTitle id="html-preview-full-title" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box component="span" sx={{ flexGrow: 1 }}>{title}</Box>
          <IconButton aria-label={t('Close preview')} onClick={() => setFull(false)}><Close /></IconButton>
        </DialogTitle>
        <Box sx={{ flexGrow: 1, p: 2, bgcolor: tokens.sunken }}>
          <Frame html={html} title={t('{{title}} (full screen)', { title })} width="100%" height="100%" />
        </Box>
      </Dialog>
    </Box>
  );
}
