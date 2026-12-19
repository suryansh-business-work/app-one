/** One translation of one text: its words or plural forms, where it stands, and what can be done with it. */
import { notifySuccess, t, usePortal, type Translated } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { explain, pluralForms, removeText, saveText, SOURCE, type Language, type TextDetail, type Translation } from './api.ts';
import { StateChip } from './parts.tsx';

type Forms = Record<string, string>;

/** The fields of a translation: one for a plain text, one per plural form for a text that counts. */
export function formsOf(value: Translated | null, keys: readonly string[]): Forms {
  return Object.fromEntries(keys.map((k) => [k, value === null ? '' : typeof value === 'string' ? (k === 'other' ? value : '') : value[k] ?? '']));
}

const same = (a: Forms, b: Forms): boolean => Object.keys(a).every((k) => a[k] === b[k]);

type Props = Readonly<{
  text: TextDetail;
  language: Language;
  translation: Translation | null;
  /** '' everywhere, else the one place it is for. */
  place?: string;
  heading: string;
  manages: boolean;
  /** It was saved or removed: the page reads the text again. */
  onChanged: () => void;
}>;

export function TextEditor({ text, language, translation, place = '', heading, manages, onChanged }: Props) {
  const { org } = usePortal();
  const counts = text.one !== null;
  const keys = counts ? pluralForms(language.code) : ['other'];
  const first = formsOf(translation?.value ?? null, keys);
  const [forms, setForms] = useState<Forms>(first);
  const [seen, setSeen] = useState<Forms>(first);
  // Someone else (or the AI) saved a new one: it shows, unless this person is writing.
  if (!same(first, seen)) {
    setSeen(first);
    if (same(forms, seen)) setForms(first);
  }
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const source = language.code === SOURCE;
  const english = source ? text.text : text.wording;
  const changed = !same(forms, first);
  const waits = translation !== null && translation.state !== 'approved';

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      onChanged();
    } catch (error) {
      setProblem(explain(error));
    } finally {
      setBusy(false);
    }
  };
  const save = (approve: boolean) => run(async () => {
    const filled = Object.fromEntries(Object.entries(forms).map(([k, v]) => [k, v.trim()] as const).filter(([k, v]) => k === 'other' || v));
    const done = await saveText(org.slug, text.id, language.code, { value: counts ? filled : filled.other!, place, approve, version: translation?.version ?? 0 });
    setWarnings(done.warnings);
    setForms(formsOf(done.translation.value, keys));
    notifySuccess(approve ? t('Saved and approved.') : t('Saved. It waits for approval.'));
  });
  const remove = () => run(async () => {
    await removeText(org.slug, text.id, language.code, place);
    setForms(formsOf(null, keys));
    notifySuccess(source ? t('The original words are back.') : t('The translation is removed.'));
  });

  return (
    <Box component="section" aria-label={heading} sx={{ py: 1.25, borderTop: 1, borderColor: 'divider' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.75 }}>
        <Typography variant="subtitle2" component="h4" sx={{ flexGrow: 1 }}>{heading}</Typography>
        {(translation || !source) && <StateChip state={translation?.state ?? 'missing'} />}
      </Stack>
      <Stack spacing={1}>
        {keys.map((k) => (
          <TextField
            key={k}
            multiline
            size="small"
            label={counts ? (k === 'other' ? t('Any other number') : t('Plural form “{{form}}”', { form: k })) : heading}
            placeholder={counts && k === 'one' ? text.one! : english}
            value={forms[k]}
            onChange={(e) => setForms({ ...forms, [k]: e.target.value })}
            slotProps={{ htmlInput: { lang: language.code, dir: language.rtl ? 'rtl' : 'auto' } }}
          />
        ))}
        {translation?.state === 'outdated' && (
          <Typography variant="caption" color="text.secondary">{t('It was translated from “{{said}}”. Approve it when it still fits.', { said: translation.said })}</Typography>
        )}
        {translation?.state === 'review' && translation.live !== null && (
          <Typography variant="caption" color="text.secondary">{t('People see the approved translation until this one is approved.')}</Typography>
        )}
        {warnings.map((w) => <Alert key={w} severity="warning">{w}</Alert>)}
        {problem && <Alert severity="error" action={<Button color="inherit" size="small" onClick={onChanged}>{t('Load again')}</Button>}>{problem}</Alert>}
        <Stack direction="row" spacing={1}>
          {manages && (
            <Button size="small" variant="contained" disabled={busy || !forms.other!.trim() || !(changed || waits)} onClick={() => void save(true)}>
              {changed ? t('Save and approve') : t('Approve')}
            </Button>
          )}
          <Button size="small" variant="outlined" disabled={busy || !forms.other!.trim() || !changed} onClick={() => void save(false)}>{t('Save for review')}</Button>
          {manages && translation && <Button size="small" color="inherit" disabled={busy} onClick={() => void remove()}>{t('Remove')}</Button>}
        </Stack>
      </Stack>
    </Box>
  );
}
