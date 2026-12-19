/** Pieces the prompt pages share: the status, the prompt's text with its placeholders marked, copying it, and opening it in an AI app. */
import { StatusChip, type Tone } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import { useState, type ReactNode } from 'react';
import { useAct } from './common.tsx';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  approved: { label: 'Approved', tone: 'good' },
  draft: { label: 'Draft', tone: 'warn' },
  deprecated: { label: 'Archived', tone: 'neutral' },
};
export function PromptStatus({ value }: Readonly<{ value: string }>) {
  return <StatusChip label={STATUS[value]?.label ?? value} tone={STATUS[value]?.tone ?? 'neutral'} />;
}

const PLACEHOLDER = /(\{\{\s*[\w.-]+\s*\}\})/g;

/** The text of a prompt as it is written, its {{placeholders}} marked. */
export function PromptText({ text, label = 'Prompt' }: Readonly<{ text: string; label?: string }>) {
  const parts = text.split(PLACEHOLDER);
  return (
    <Box
      component="pre" role="region" aria-label={label} tabIndex={0}
      sx={{ m: 0, p: 1.5, borderRadius: 1, bgcolor: 'action.hover', maxHeight: 480, overflowY: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', font: 'inherit', fontSize: '0.875rem', lineHeight: 1.6 }}
    >
      {parts.map((part, i) => (i % 2 ? <Box key={i} component="mark" sx={{ bgcolor: 'action.selected', color: 'primary.main', fontWeight: 600, borderRadius: 0.5, px: 0.25 }}>{part}</Box> : part))}
    </Box>
  );
}

/** The AI apps a prompt opens in; those that take no text in their address get it from the clipboard. */
const APPS: Array<{ id: string; label: string; url: (text: string) => string; pastes?: boolean }> = [
  { id: 'chatgpt', label: 'ChatGPT', url: (t) => `https://chatgpt.com/?q=${encodeURIComponent(t)}` },
  { id: 'claude', label: 'Claude', url: (t) => `https://claude.ai/new?q=${encodeURIComponent(t)}` },
  { id: 'gemini', label: 'Gemini', url: () => 'https://gemini.google.com/app', pastes: true },
  { id: 'perplexity', label: 'Perplexity', url: (t) => `https://www.perplexity.ai/search?q=${encodeURIComponent(t)}` },
];
/** Longer texts do not fit in an address: the app opens empty and the prompt waits in the clipboard. */
const LONGEST = 6000;
export const appName = (id: string) => APPS.find((a) => a.id === id)?.label ?? 'Another app';

/** Copy the prompt, or open it in an AI app; `onUse` hears of each use. */
export function UsePrompt({ text, onUse, children }: Readonly<{ text: string; onUse: (action: 'copy' | 'open', target: string) => void; children?: ReactNode }>) {
  const act = useAct();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const copy = (done: string) => act(() => navigator.clipboard.writeText(text), done);
  const open = async (app: (typeof APPS)[number]) => {
    setAnchor(null);
    const pastes = app.pastes || text.length > LONGEST;
    window.open(pastes ? app.url('') : app.url(text), '_blank', 'noopener,noreferrer');
    if (pastes) await copy(`The prompt is copied: paste it into ${app.label}.`);
    onUse('open', app.id);
  };
  return (
    <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
      <Button variant="contained" onClick={() => void copy('Prompt copied.').then((ok) => ok && onUse('copy', ''))}>Copy</Button>
      <Button variant="outlined" color="inherit" aria-haspopup="menu" aria-expanded={!!anchor} onClick={(e) => setAnchor(e.currentTarget)}>Open in an AI app</Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {APPS.map((a) => <MenuItem key={a.id} onClick={() => void open(a)}>{a.label}</MenuItem>)}
      </Menu>
      {children}
    </Stack>
  );
}
