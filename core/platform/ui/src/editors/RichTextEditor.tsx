import Box from '@mui/material/Box';
import Skeleton from '@mui/material/Skeleton';
import DOMPurify from 'dompurify';
import { lazy, Suspense, useMemo } from 'react';
import { tokens } from '../theme.ts';

/** A person (or anything) that can be @mentioned. `id` is stored in the HTML as `data-id`. */
export type MentionItem = { id: string; label: string; hint?: string };

export type RichTextEditorProps = Readonly<{
  label: string;
  /** HTML; '' when empty. */
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  /** Turns on @mentions: the people matching what was typed after "@". */
  mentions?: (query: string, signal: AbortSignal) => Promise<MentionItem[]>;
  /** At most this many characters (the editor stops taking more and shows a counter). */
  maxLength?: number;
  minHeight?: number;
  disabled?: boolean;
  error?: boolean;
  helperText?: string;
  autoFocus?: boolean;
  /** Hide the formatting toolbar (comments, short notes). */
  hideToolbar?: boolean;
}>;

const Impl = lazy(() => import('./RichTextEditorImpl.tsx'));

/**
 * Rich text with bold, italic, underline, strike, lists, quotes, links, undo and optional @mentions; the value is
 * HTML. The editor (tiptap) loads on first use, so pages without it stay small.
 */
export function RichTextEditor(props: RichTextEditorProps) {
  return (
    <Suspense fallback={<Box><Skeleton variant="text" width={120} /><Skeleton variant="rounded" height={(props.minHeight ?? 140) + 40} /></Box>}>
      <Impl {...props} />
    </Suspense>
  );
}

/** The people @mentioned in a rich-text value, each once, in order. */
export function mentionsOf(html: string): MentionItem[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const seen = new Map<string, MentionItem>();
  doc.querySelectorAll('[data-type="mention"][data-id]:not([data-id=""])').forEach((el) => {
    const id = el.getAttribute('data-id')!;
    if (!seen.has(id)) seen.set(id, { id, label: el.getAttribute('data-label') || el.textContent!.replace(/^@/, '') });
  });
  return [...seen.values()];
}

/** Rich text as plain text (search, previews, notifications). */
export function plainTextOf(html: string): string {
  const doc = new DOMParser().parseFromString(html.replace(/<\/(p|li|h\d|blockquote)>/gi, '</$1>\n').replace(/<br\s*\/?>/gi, '\n'), 'text/html');
  return doc.body.textContent!.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

/** Rich text cleaned of anything active (scripts, handlers, iframes, javascript: links). */
export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'iframe', 'form', 'input', 'button', 'textarea', 'select'],
    ADD_ATTR: ['target', 'data-type', 'data-id', 'data-label'],
  });
}

/** The look of rich text: shared by the editor and the read-only view. */
export const richTextSx = {
  fontSize: 14,
  lineHeight: 1.6,
  wordBreak: 'break-word',
  '& p': { my: 0.5 },
  '& ul, & ol': { pl: 3, my: 0.5 },
  '& blockquote': { borderLeft: 3, borderColor: tokens.borderStrong, pl: 1.5, ml: 0, my: 1, color: tokens.textSecondary },
  '& a': { color: tokens.accentText },
  '& code': { fontFamily: tokens.mono, fontSize: 13, bgcolor: tokens.raised, px: 0.5, borderRadius: 0.5 },
  '& pre': { fontFamily: tokens.mono, fontSize: 13, bgcolor: tokens.raised, p: 1, borderRadius: 1, overflowX: 'auto' },
  '& [data-type="mention"]': { color: tokens.accentText, bgcolor: tokens.accentSoft, borderRadius: 0.5, px: 0.375, fontWeight: 500, whiteSpace: 'nowrap' },
} as const;

/** Shows saved rich text safely. */
export function RichTextView({ html, emptyText = '—' }: Readonly<{ html: string | null | undefined; emptyText?: string }>) {
  const clean = useMemo(() => (html ? sanitizeHtml(html) : ''), [html]);
  if (!clean.trim()) return <Box component="span" sx={{ color: tokens.textMuted }}>{emptyText}</Box>;
  return <Box sx={richTextSx} dangerouslySetInnerHTML={{ __html: clean }} />;
}
