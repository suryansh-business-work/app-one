/** A message the way WhatsApp shows it: header, bold and italic text, the small footer line and the buttons. */
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import { useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { Fragment, type ReactNode } from 'react';

export type WaButton = { text: string; kind: 'reply' | 'url' | 'phone'; value: string };
export type WaHeader = { kind: string; text: string; url: string };

/** The buttons a template keeps (a JSON list), or none when absent or broken. */
export function buttonsOf(raw: unknown): WaButton[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((b): b is WaButton => typeof b === 'object' && b !== null && typeof (b as WaButton).text === 'string') : [];
  } catch {
    return [];
  }
}

const MARKS: Array<[RegExp, 'strong' | 'em' | 's' | 'code']> = [[/\*([^*\n]+)\*/, 'strong'], [/_([^_\n]+)_/, 'em'], [/~([^~\n]+)~/, 's'], [/```([^`]+)```/, 'code']];

/** *bold*, _italic_, ~struck~ and ```code```, as WhatsApp writes them. */
export function formatted(text: string): ReactNode {
  for (const [pattern, Tag] of MARKS) {
    const m = pattern.exec(text);
    if (m) {
      return (
        <Fragment>
          {formatted(text.slice(0, m.index))}
          <Tag>{formatted(m[1]!)}</Tag>
          {formatted(text.slice(m.index + m[0].length))}
        </Fragment>
      );
    }
  }
  return text;
}

/** Puts the values in: {{1}} becomes its value, and stays readable when there is none. */
export const fillText = (text: string, vars: Record<string, string>) => text.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (all, k: string) => vars[k] || all);

/** Only web addresses open from a preview. */
export const safeUrl = (url: string) => (/^https?:\/\/\S+$/i.test(url) ? url : null);

function Media({ header }: Readonly<{ header: WaHeader }>) {
  const url = safeUrl(header.url);
  if (header.kind === 'text') return header.text ? <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>{header.text}</Typography> : null;
  if (header.kind === 'image' && url) return <Box component="img" src={url} alt="Header" sx={{ width: '100%', borderRadius: 1, mb: 0.5, display: 'block' }} />;
  if (header.kind === 'video' && url) return <Box component="video" src={url} controls aria-label="Header video" sx={{ width: '100%', borderRadius: 1, mb: 0.5, display: 'block' }} />;
  return (
    <Box sx={{ p: 1.5, mb: 0.5, borderRadius: 1, bgcolor: 'rgba(0,0,0,0.08)', textAlign: 'center' }}>
      <Typography variant="caption" sx={{ color: 'inherit' }}>{header.kind === 'document' ? header.text || 'Document' : `Add the ${header.kind} address to see it here`}</Typography>
    </Box>
  );
}

/** WhatsApp's own colours, in light and dark. */
const COLOURS = { light: { page: '#efeae2', bubble: '#ffffff', text: '#111b21', quiet: '#54656f', link: '#006a99' }, dark: { page: '#0b141a', bubble: '#202c33', text: '#e9edef', quiet: '#aebac1', link: '#53bdeb' } };

/** `mode`: how the reader's phone is set; as this portal is when left out. */
export function WhatsappBubble({ body, header, footer = '', buttons = [], mode }: Readonly<{ body: string; header?: WaHeader; footer?: string; buttons?: WaButton[]; mode?: 'light' | 'dark' }>) {
  const theme = useTheme();
  const c = COLOURS[mode ?? theme.palette.mode];
  return (
    <Box role="figure" aria-label="WhatsApp preview" sx={{ p: 2, borderRadius: 2, bgcolor: c.page, color: c.text }}>
      <Box sx={{ maxWidth: 320, p: 1, borderRadius: 1.5, borderTopLeftRadius: 0, bgcolor: c.bubble }}>
        {header && header.kind !== 'none' && <Media header={header} />}
        <Typography variant="body2" component="div" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{formatted(body)}</Typography>
        {footer && <Typography variant="caption" component="div" sx={{ color: c.quiet, mt: 0.5 }}>{footer}</Typography>}
        {buttons.map((b, i) => {
          const url = b.kind === 'url' ? safeUrl(b.value) : null;
          const line = { display: 'block', textAlign: 'center', py: 0.75, mt: 0.75, borderTop: 1, borderColor: 'divider', color: c.link } as const;
          return url ? (
            <Link key={i} href={url} target="_blank" rel="noreferrer" variant="body2" sx={line}>{b.text}</Link>
          ) : (
            <Typography key={i} variant="body2" sx={line}>{b.text}{b.kind === 'phone' && b.value ? ` (${b.value})` : ''}</Typography>
          );
        })}
      </Box>
    </Box>
  );
}
