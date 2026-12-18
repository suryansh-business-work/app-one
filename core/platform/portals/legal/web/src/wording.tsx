/**
 * Legal wording: rich text (HTML) from the editor, or the plain text older records and imports hold. Both are read
 * the same way everywhere; plain text becomes HTML only once somebody edits it.
 */
import { RichTextEditor, RichTextView, sanitizeHtml } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import { str } from './api.ts';
import type { PortalRecord } from '@dashapp/platform-ui';

/** The server keeps at most 100,000 characters, tags included. */
const MAX_LENGTH = 95_000;
const HTML_START = /^\s*<(p|h\d?|ul|ol|div|blockquote|table)[\s>]/i;
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

export const isHtml = (content: string): boolean => HTML_START.test(content);
export const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (c) => ESCAPES[c] as string);

/** Wording as HTML: a paragraph for every block of plain text, with its line breaks. */
export function toHtml(content: string): string {
  if (isHtml(content) || !content.trim()) return content;
  return content.trim().split(/\n{2,}/).map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`).join('');
}

export function WordingView({ content, empty = 'No content yet.' }: Readonly<{ content: string; empty?: string }>) {
  return <Box sx={{ overflowWrap: 'anywhere' }}><RichTextView html={toHtml(content)} emptyText={empty} /></Box>;
}

export function WordingField({ label, value, onChange, error, help, minHeight = 260 }: Readonly<{
  label: string; value: string; onChange: (html: string) => void; error?: string; help?: string; minHeight?: number;
}>) {
  return (
    <RichTextEditor
      label={label} value={toHtml(value)} onChange={onChange} maxLength={MAX_LENGTH} minHeight={minHeight}
      error={Boolean(error)} helperText={error ?? help}
    />
  );
}

/** A printable copy of a record's wording in a new window. */
export function printWording(record: PortalRecord) {
  const win = window.open('', '_blank');
  if (!win) return;
  const title = escapeHtml(str(record.values.title));
  const body = sanitizeHtml(toHtml(str(record.values.content)));
  win.document.write(`<!doctype html><title>${title}</title><body style="font-family:serif;max-width:720px;margin:40px auto;line-height:1.5"><h1>${title}</h1>${body}</body>`);
  win.document.close();
  win.print();
}
