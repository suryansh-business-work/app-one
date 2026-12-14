import Box from '@mui/material/Box';
import Skeleton from '@mui/material/Skeleton';
import { lazy, Suspense } from 'react';

export type CodeLanguage = 'html' | 'mjml' | 'json' | 'text';

export type CodeEditorProps = Readonly<{
  label: string;
  value: string;
  onChange?: (value: string) => void;
  language: CodeLanguage;
  readOnly?: boolean;
  /** Editor height in px (it scrolls inside). */
  height?: number;
  /** Wrap long lines at first (a toggle changes it). */
  wrap?: boolean;
  placeholder?: string;
  error?: boolean;
  helperText?: string;
}>;

const Impl = lazy(() => import('./CodeEditorImpl.tsx'));

/**
 * A code editor for HTML, MJML (XML) and JSON with syntax colours, line numbers, a word-wrap toggle and Format.
 * CodeMirror loads on first use. Tab moves focus as everywhere else; indent with Ctrl+] and Ctrl+[.
 */
export function CodeEditor(props: CodeEditorProps) {
  return (
    <Suspense fallback={<Box><Skeleton variant="text" width={120} /><Skeleton variant="rounded" height={props.height ?? 320} /></Box>}>
      <Impl {...props} />
    </Suspense>
  );
}

/** JSON indented by two spaces; the text unchanged when it is not valid JSON. */
export function formatJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'mj-image', 'mj-divider', 'mj-spacer', 'mj-breakpoint', 'mj-all', 'mj-class', 'mj-font']);
/** Elements whose content is kept exactly as written. */
const RAW = new Set(['pre', 'textarea', 'script', 'style', 'mj-raw', 'mj-style', 'mj-text', 'mj-button']);

/**
 * HTML or MJML with one element per line, indented by two spaces. Text inside `pre`, `style`, `script`, `mj-text`
 * and other raw elements is kept as written; comments stay on their own line.
 */
export function formatMarkup(source: string): string {
  const tokens = source.match(/<!--[\s\S]*?-->|<[^>]+>|[^<]+/g);
  if (!tokens) return source;
  const lines: string[] = [];
  let depth = 0;
  let raw: string | null = null;
  let rawText = '';
  const pad = () => '  '.repeat(depth);
  for (const token of tokens) {
    if (raw) {
      if (new RegExp(`^</${raw}\\s*>$`, 'i').test(token)) {
        lines[lines.length - 1] += `${rawText}${token}`;
        raw = null;
        rawText = '';
        depth -= 1;
      } else {
        rawText += token;
      }
      continue;
    }
    if (/^<[!?]/.test(token)) { lines.push(pad() + token.trim()); continue; }
    if (token.startsWith('</')) { depth = Math.max(0, depth - 1); lines.push(pad() + token.trim()); continue; }
    if (token.startsWith('<')) {
      const name = /^<([a-z0-9-]*)/i.exec(token)![1]!.toLowerCase();
      lines.push(pad() + token.trim());
      if (token.endsWith('/>') || VOID.has(name)) continue;
      depth += 1;
      if (RAW.has(name)) raw = name;
      continue;
    }
    const text = token.trim();
    if (text) lines.push(pad() + text.replace(/\s+/g, ' '));
  }
  if (raw) lines[lines.length - 1] += rawText;
  return lines.join('\n');
}
