import AutoFixHigh from '@mui/icons-material/AutoFixHigh';
import WrapText from '@mui/icons-material/WrapText';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { html } from '@codemirror/lang-html';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { bracketMatching, foldGutter, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, placeholder as cmPlaceholder } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormHelperText from '@mui/material/FormHelperText';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import Typography from '@mui/material/Typography';
import { useEffect, useId, useRef, useState } from 'react';
import { t } from '../i18n/texts.ts';
import { tokens } from '../theme.ts';
import { formatJson, formatMarkup, type CodeEditorProps, type CodeLanguage } from './CodeEditor.tsx';

/** Syntax colours from the theme's CSS variables, so light and dark both read well. */
const highlight = HighlightStyle.define([
  { tag: [tags.tagName, tags.keyword], color: tokens.accentText },
  { tag: [tags.attributeName, tags.propertyName], color: tokens.violet },
  { tag: [tags.string, tags.attributeValue], color: tokens.success },
  { tag: [tags.number, tags.bool, tags.null], color: tokens.warning },
  { tag: [tags.comment], color: tokens.textMuted, fontStyle: 'italic' },
  { tag: [tags.angleBracket, tags.punctuation, tags.bracket], color: tokens.textSecondary },
]);

const editorTheme = EditorView.theme({
  '&': { color: tokens.text, backgroundColor: tokens.card, fontSize: '13px', height: '100%' },
  '.cm-scroller': { fontFamily: tokens.mono, lineHeight: '1.55' },
  '.cm-content': { caretColor: tokens.text },
  '.cm-gutters': { backgroundColor: tokens.raised, color: tokens.textMuted, border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: tokens.hover },
  '&.cm-focused': { outline: 'none' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: tokens.accentSoft },
  '.cm-cursor': { borderLeftColor: tokens.text },
});

export function languageOf(language: CodeLanguage): Extension {
  switch (language) {
    case 'html': return html();
    case 'mjml': return xml();
    case 'json': return json();
    default: return [];
  }
}

/** The CodeMirror editor behind `CodeEditor` (loaded on first use). */
export default function CodeEditorImpl({ label, value, onChange, language, readOnly = false, height = 320, wrap = false, placeholder, error = false, helperText }: CodeEditorProps) {
  const labelId = useId();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [wrapping, setWrapping] = useState(wrap);
  const compartments = useRef({ lang: new Compartment(), wrap: new Compartment(), readOnly: new Compartment() });

  useEffect(() => {
    const c = compartments.current;
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(), highlightActiveLineGutter(), foldGutter(), history(), drawSelection(), indentOnInput(), bracketMatching(), highlightActiveLine(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          syntaxHighlighting(highlight),
          editorTheme,
          cmPlaceholder(placeholder ?? ''),
          EditorView.contentAttributes.of({ 'aria-labelledby': labelId, 'aria-multiline': 'true' }),
          c.lang.of(languageOf(language)),
          c.wrap.of(wrapping ? EditorView.lineWrapping : []),
          c.readOnly.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
          EditorView.updateListener.of((u) => { if (u.docChanged) onChangeRef.current?.(u.state.doc.toString()); }),
        ],
      }),
    });
    view.current = editor;
    return () => { editor.destroy(); view.current = null; };
    // The editor is made once; the effects below follow prop changes.
  }, []);

  useEffect(() => {
    const editor = view.current!;
    if (editor.state.doc.toString() !== value) editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
  }, [value]);
  useEffect(() => { view.current!.dispatch({ effects: compartments.current.lang.reconfigure(languageOf(language)) }); }, [language]);
  useEffect(() => { view.current!.dispatch({ effects: compartments.current.wrap.reconfigure(wrapping ? EditorView.lineWrapping : []) }); }, [wrapping]);
  useEffect(() => {
    view.current!.dispatch({ effects: compartments.current.readOnly.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]) });
  }, [readOnly]);

  const format = () => {
    const text = view.current!.state.doc.toString();
    const next = language === 'json' ? formatJson(text) : formatMarkup(text);
    if (next !== text) view.current!.dispatch({ changes: { from: 0, to: text.length, insert: next } });
  };

  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 0.5 }}>
        <Typography id={labelId} variant="body2" color={error ? 'error' : 'text.secondary'} sx={{ flexGrow: 1 }}>{label}</Typography>
        <ToggleButton value="wrap" size="small" selected={wrapping} onChange={() => setWrapping((w) => !w)} aria-label={t('Wrap long lines')} sx={{ py: 0.25 }}>
          <WrapText fontSize="small" />
        </ToggleButton>
        {!readOnly && language !== 'text' && <Button size="small" color="inherit" startIcon={<AutoFixHigh fontSize="small" />} onClick={format}>{t('Format')}</Button>}
      </Stack>
      <Box ref={host} data-language={language} sx={{ height, overflow: 'hidden', border: 1, borderColor: error ? 'error.main' : 'divider', borderRadius: 1, '&:focus-within': { borderColor: error ? 'error.main' : tokens.focus }, '& .cm-editor': { height: '100%' } }} />
      {helperText && <FormHelperText error={error}>{helperText}</FormHelperText>}
    </Box>
  );
}
