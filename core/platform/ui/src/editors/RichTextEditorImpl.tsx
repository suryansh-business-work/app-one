import FormatBold from '@mui/icons-material/FormatBold';
import FormatItalic from '@mui/icons-material/FormatItalic';
import FormatListBulleted from '@mui/icons-material/FormatListBulleted';
import FormatListNumbered from '@mui/icons-material/FormatListNumbered';
import FormatQuote from '@mui/icons-material/FormatQuote';
import FormatUnderlined from '@mui/icons-material/FormatUnderlined';
import InsertLink from '@mui/icons-material/InsertLink';
import Redo from '@mui/icons-material/Redo';
import StrikethroughS from '@mui/icons-material/StrikethroughS';
import Undo from '@mui/icons-material/Undo';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormHelperText from '@mui/material/FormHelperText';
import IconButton from '@mui/material/IconButton';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Popover from '@mui/material/Popover';
import Popper from '@mui/material/Popper';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import Mention from '@tiptap/extension-mention';
import { CharacterCount, Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { numberText } from '../i18n/formats.ts';
import { t } from '../i18n/texts.ts';
import { tokens } from '../theme.ts';
import { richTextSx, type MentionItem, type RichTextEditorProps } from './RichTextEditor.tsx';

type MentionPopup = { items: MentionItem[]; loading: boolean; index: number; anchor: { getBoundingClientRect: () => DOMRect }; pick: (item: MentionItem) => void };

const ZERO_RECT = { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 } as DOMRect;
/** A Popper anchor at the text being typed (a zero box when tiptap has none). */
export const caretAnchor = (clientRect: (() => DOMRect | null) | null | undefined) => ({ getBoundingClientRect: () => clientRect?.() ?? ZERO_RECT });
const toPopup = (props: SuggestionProps<MentionItem>): MentionPopup => ({
  items: props.items, loading: props.loading, index: 0, anchor: caretAnchor(props.clientRect), pick: (item) => props.command({ id: item.id, label: item.label }),
});

/** http(s), mailto and tel links only; a bare domain gets https://. */
export function safeLink(input: string): string | null {
  const url = input.trim();
  if (!url) return null;
  if (/^(mailto|tel):/i.test(url)) return url;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
  try {
    const parsed = new URL(withScheme);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function ToolButton({ label, active, onClick, disabled, children }: Readonly<{ label: string; active?: boolean; onClick: () => void; disabled?: boolean; children: ReactNode }>) {
  return (
    <Tooltip title={label} describeChild>
      <span>
        <IconButton size="small" aria-label={label} aria-pressed={active} onClick={onClick} disabled={disabled}
          sx={{ borderRadius: 1, color: active ? tokens.accentText : 'text.secondary', bgcolor: active ? tokens.accentSoft : undefined }}>
          {children}
        </IconButton>
      </span>
    </Tooltip>
  );
}

function LinkPopover({ editor, anchor, onClose }: Readonly<{ editor: Editor; anchor: HTMLElement | null; onClose: () => void }>) {
  const current = String(editor.getAttributes('link').href ?? '');
  const [text, setText] = useState(current);
  const [error, setError] = useState('');
  const apply = () => {
    const href = safeLink(text);
    if (!href) { setError(t('Enter a web address, like example.com')); return; }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    onClose();
  };
  return (
    <Popover open={Boolean(anchor)} anchorEl={anchor} onClose={onClose} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
      <Stack component="form" spacing={1} sx={{ p: 1.5, width: 320 }} onSubmit={(e) => { e.preventDefault(); apply(); }}>
        <TextField autoFocus label={t('Link address')} value={text} onChange={(e) => { setText(e.target.value); setError(''); }} error={Boolean(error)} helperText={error || ' '} />
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          {current && <Button color="inherit" onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onClose(); }}>{t('Remove link')}</Button>}
          <Button type="submit" variant="contained">{t('Apply')}</Button>
        </Stack>
      </Stack>
    </Popover>
  );
}

type LoadedProps = Pick<RichTextEditorProps, 'label' | 'value' | 'maxLength' | 'helperText' | 'hideToolbar'> & {
  editor: Editor;
  minHeight: number;
  disabled: boolean;
  error: boolean;
  labelId: string;
  helperId: string;
  emitted: { current: string };
  popup: MentionPopup | null;
};

/** The toolbar, the editing area and the mention list around a created editor. */
function LoadedEditor({ editor, labelId, helperId, emitted, popup, label, value, maxLength, minHeight, disabled, error, helperText, hideToolbar }: Readonly<LoadedProps>) {
  const [linkAnchor, setLinkAnchor] = useState<HTMLElement | null>(null);

  // A value set from outside (a reset, a loaded record) replaces the content.
  useEffect(() => {
    if (value !== emitted.current) {
      emitted.current = value;
      editor.commands.setContent(value, { emitUpdate: false });
    }
  }, [value, editor, emitted]);
  useEffect(() => { editor.setEditable(!disabled, false); }, [disabled, editor]);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'),
      bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), quote: e.isActive('blockquote'), link: e.isActive('link'),
      canUndo: e.can().undo(), canRedo: e.can().redo(), count: e.storage.characterCount.characters() as number,
    }),
  });

  const run = (fn: (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => () => { fn(editor.chain().focus()).run(); };
  // Arrow keys also move between toolbar buttons.
  const onToolbarKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = buttons[(at + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length];
    next?.focus();
    e.preventDefault();
  };

  return (
    <Box>
      <Typography id={labelId} variant="body2" component="div" sx={{ mb: 0.5, color: error ? 'error.main' : 'text.secondary' }}>{label}</Typography>
      <Box sx={{ border: 1, borderColor: error ? 'error.main' : 'divider', borderRadius: 1, bgcolor: disabled ? tokens.raised : 'background.paper', '&:focus-within': { borderColor: error ? 'error.main' : tokens.focus, boxShadow: `0 0 0 1px ${error ? tokens.error : tokens.focus}` } }}>
        {!hideToolbar && (
          <Stack direction="row" role="toolbar" aria-label={t('{{label}} formatting', { label })} onKeyDown={onToolbarKey}
            sx={{ flexWrap: 'wrap', gap: 0.25, p: 0.5, borderBottom: 1, borderColor: 'divider' }}>
            <ToolButton label={t('Bold')} active={state.bold} disabled={disabled} onClick={run((c) => c.toggleBold())}><FormatBold fontSize="small" /></ToolButton>
            <ToolButton label={t('Italic')} active={state.italic} disabled={disabled} onClick={run((c) => c.toggleItalic())}><FormatItalic fontSize="small" /></ToolButton>
            <ToolButton label={t('Underline')} active={state.underline} disabled={disabled} onClick={run((c) => c.toggleUnderline())}><FormatUnderlined fontSize="small" /></ToolButton>
            <ToolButton label={t('Strikethrough')} active={state.strike} disabled={disabled} onClick={run((c) => c.toggleStrike())}><StrikethroughS fontSize="small" /></ToolButton>
            <ToolButton label={t('Bulleted list')} active={state.bullet} disabled={disabled} onClick={run((c) => c.toggleBulletList())}><FormatListBulleted fontSize="small" /></ToolButton>
            <ToolButton label={t('Numbered list')} active={state.ordered} disabled={disabled} onClick={run((c) => c.toggleOrderedList())}><FormatListNumbered fontSize="small" /></ToolButton>
            <ToolButton label={t('Quote')} active={state.quote} disabled={disabled} onClick={run((c) => c.toggleBlockquote())}><FormatQuote fontSize="small" /></ToolButton>
            <ToolButton label={t('Link')} active={state.link} disabled={disabled} onClick={() => setLinkAnchor(document.activeElement as HTMLElement)}><InsertLink fontSize="small" /></ToolButton>
            <Box sx={{ flexGrow: 1 }} />
            <ToolButton label={t('Undo')} disabled={disabled || !state.canUndo} onClick={run((c) => c.undo())}><Undo fontSize="small" /></ToolButton>
            <ToolButton label={t('Redo')} disabled={disabled || !state.canRedo} onClick={run((c) => c.redo())}><Redo fontSize="small" /></ToolButton>
          </Stack>
        )}
        <Box sx={{
          ...richTextSx,
          '& .ProseMirror': { minHeight, px: 1.5, py: 1, outline: 'none', color: disabled ? 'text.disabled' : 'text.primary' },
          '& .ProseMirror p.is-editor-empty:first-of-type::before': { content: 'attr(data-placeholder)', color: tokens.textMuted, float: 'left', height: 0, pointerEvents: 'none' },
        }}>
          <EditorContent editor={editor} />
        </Box>
      </Box>
      <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 1 }}>
        <FormHelperText id={helperId} error={error}>{helperText ?? ' '}</FormHelperText>
        {maxLength && <FormHelperText sx={{ fontVariantNumeric: 'tabular-nums' }}>{numberText(state.count)} / {numberText(maxLength)}</FormHelperText>}
      </Stack>
      {linkAnchor && <LinkPopover editor={editor} anchor={linkAnchor} onClose={() => setLinkAnchor(null)} />}
      <Popper open={Boolean(popup)} anchorEl={popup ? popup.anchor : null} placement="bottom-start" sx={{ zIndex: 1500 }}>
        <Paper variant="outlined" sx={{ minWidth: 220, maxWidth: 320, py: 0.5 }}>
          {popup && popup.items.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ px: 1.5, py: 0.75 }}>{popup.loading ? t('Searching…') : t('No matches')}</Typography>}
          <Box role="listbox" aria-label={t('Mention suggestions')}>
            {popup?.items.map((item, i) => (
              <ListItemButton key={item.id} role="option" aria-selected={i === popup.index} selected={i === popup.index} dense onMouseDown={(e) => { e.preventDefault(); popup.pick(item); }}>
                <ListItemText primary={item.label} secondary={item.hint} />
              </ListItemButton>
            ))}
          </Box>
        </Paper>
      </Popper>
    </Box>
  );
}

/**
 * The tiptap editor behind `RichTextEditor` (loaded on first use). The editor is made after the first commit
 * (`immediatelyRender: false`): a lazily loaded component may wait to be shown, and an editor made during that wait
 * would be thrown away before it was ever used.
 */
export default function RichTextEditorImpl({ value, onChange, placeholder, mentions, maxLength, minHeight = 140, disabled = false, error = false, autoFocus, ...rest }: RichTextEditorProps) {
  const labelId = useId();
  const helperId = useId();
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const mentionsRef = useRef(mentions);
  mentionsRef.current = mentions;
  const emitted = useRef(value);
  const [popup, setPopup] = useState<MentionPopup | null>(null);
  // The suggestion's key handler reads the popup between renders, so the ref changes with the state, not after it.
  const popupRef = useRef<MentionPopup | null>(null);
  const show = (next: MentionPopup | null) => { popupRef.current = next; setPopup(next); };

  const editor = useEditor({
    immediatelyRender: false,
    content: value,
    editable: !disabled,
    autofocus: autoFocus ? 'end' : false,
    extensions: [
      StarterKit.configure({ heading: false, codeBlock: false, horizontalRule: false, link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } } }),
      Placeholder.configure({ placeholder: placeholder ?? '' }),
      CharacterCount.configure({ limit: maxLength ?? null }),
      ...(mentions ? [Mention.configure({
        HTMLAttributes: { class: 'mention' },
        suggestion: {
          // A failed search shows "No matches" (the suggestion plugin catches it).
          items: async ({ query, signal }: { query: string; signal: AbortSignal }) => (await mentionsRef.current!(query, signal)).slice(0, 8),
          render: () => ({
            onStart: (props: SuggestionProps<MentionItem>) => show(toPopup(props)),
            onUpdate: (props: SuggestionProps<MentionItem>) => show(toPopup(props)),
            onExit: () => show(null),
            // Escape needs nothing here: the plugin closes the suggestion itself.
            onKeyDown: ({ event }: SuggestionKeyDownProps) => {
              const now = popupRef.current!;
              if (!now.items.length) return false;
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                const step = event.key === 'ArrowDown' ? 1 : -1;
                show({ ...now, index: (now.index + step + now.items.length) % now.items.length });
                return true;
              }
              if (event.key === 'Enter' || event.key === 'Tab') { now.pick(now.items[now.index]!); return true; }
              return false;
            },
          }),
        },
      })] : []),
    ],
    // useEditor applies these options again after every render, so aria-invalid stays current here.
    editorProps: { attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': labelId, 'aria-describedby': helperId, 'aria-invalid': String(error) } },
    onUpdate: ({ editor: e }) => {
      const html = e.isEmpty ? '' : e.getHTML();
      emitted.current = html;
      onChangeRef.current(html);
    },
  });

  if (!editor) return <Box><Skeleton variant="text" width={120} /><Skeleton variant="rounded" height={minHeight + 40} /></Box>;
  return <LoadedEditor {...rest} editor={editor} labelId={labelId} helperId={helperId} emitted={emitted} popup={popup} value={value} maxLength={maxLength} minHeight={minHeight} disabled={disabled} error={error} />;
}
