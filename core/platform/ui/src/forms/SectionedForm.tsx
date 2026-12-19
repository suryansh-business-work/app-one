import ErrorOutline from '@mui/icons-material/ErrorOutlineOutlined';
import ExpandMore from '@mui/icons-material/ExpandMore';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { t, tn } from '../i18n/texts.ts';
import { ApiError, errorMessage } from '../api.ts';
import { FormProblem, FormScope } from './Form.tsx';
import type { AnyForm, FormErrors, SubmitIntent } from './useSchemaForm.ts';

export type FormSection = {
  id: string;
  title: string;
  /** One line under the title. */
  description?: ReactNode;
  /**
   * The error keys this section holds: a key covers itself and everything under it (`contacts` covers
   * `contacts.0.email`). The section's header counts them and opens on a failed save.
   */
  fields?: readonly string[];
  content: ReactNode;
  /** Open at first (default: the first section only). */
  defaultExpanded?: boolean;
};

/** Does error key `key` belong to field path `field`? */
export const coversKey = (field: string, key: string) => key === field || key.startsWith(`${field}.`) || key.startsWith(`${field}[`);

/** How many of `errors` fall in `section`. */
export const sectionErrorCount = (section: Pick<FormSection, 'fields'>, errors: Readonly<Record<string, string>>) =>
  Object.keys(errors).filter((key) => (section.fields ?? []).some((field) => coversKey(field, key))).length;

export type SectionedFormProps = Readonly<{
  sections: readonly FormSection[];
  /** Names for error keys in the summary (`{ 'contacts.0.email': 'Contact 1 · Email' }`); default the key. */
  labelOf?: (key: string) => string;
  onCancel?: () => void;
  saveLabel?: string;
  /** "Save & Continue" keeps the page open; null hides it. */
  continueLabel?: string | null;
  busyLabel?: string;
  /** Show error counts before the first save attempt (for example when editing a saved record). */
  showErrors?: boolean;
  /** Disables saving (nothing changed). */
  disabled?: boolean;
  /** Something left of the actions ("Unsaved changes"). */
  status?: ReactNode;
} & ({
  /** The form of `useSchemaForm`: it keeps the errors and sends. */
  form: AnyForm;
  errors?: undefined;
  onSubmit?: undefined;
  onFieldErrors?: undefined;
  onAttempt?: undefined;
} | {
  form?: undefined;
  /** Field errors by key path (`name`, `contacts.0.email`), from the page's own check of its values. */
  errors: Readonly<Record<string, string>>;
  /**
   * Called when there are no `errors`. Throw an `ApiError` with `fields` to put server errors on the page
   * (`onFieldErrors`); any error's message shows above the actions.
   */
  onSubmit: (intent: SubmitIntent) => Promise<unknown> | unknown;
  onFieldErrors?: (fields: Record<string, string>) => void;
  /** Someone tries to save: from now on the page may show its errors at the fields (a fresh form opens without red). */
  onAttempt?: () => void;
})>;

/**
 * A long form as accordion sections. Each section's header counts its errors (after the first save attempt) and turns
 * red; a failed save opens those sections and shows a summary of every error, each a link to its field. Actions:
 * Cancel, "Save & Continue" (stays on the page) and Save, with Expand all / Collapse all above the sections.
 * Fields find their way from the summary by `name` or `id` equal to the error key.
 */
export function SectionedForm({ sections, form: schemaForm, errors: own, labelOf, onSubmit, onFieldErrors, onAttempt, onCancel, saveLabel = t('Save'), continueLabel = t('Save & Continue'), busyLabel = t('Saving…'), showErrors = false, disabled, status }: SectionedFormProps) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(sections.filter((s, i) => s.defaultExpanded ?? i === 0).map((s) => s.id)));
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState<SubmitIntent | null>(null);
  const [failure, setProblem] = useState<string | null>(null);
  const errors: FormErrors = schemaForm?.errors ?? own!;
  const problem = schemaForm ? schemaForm.problem : failure;
  const summary = useRef<HTMLDivElement | null>(null);
  const form = useRef<HTMLFormElement | null>(null);
  const id = useId();
  const visibleErrors = attempted || showErrors ? errors : {};
  const count = Object.keys(visibleErrors).length;
  const sectionOf = useMemo(() => (key: string) => sections.find((s) => (s.fields ?? []).some((f) => coversKey(f, key))), [sections]);

  // After a failed save the summary takes focus, so a screen reader hears what is wrong.
  const [focusSummary, setFocusSummary] = useState(0);
  useEffect(() => { if (focusSummary) summary.current!.focus(); }, [focusSummary]);

  const toggle = (sectionId: string, next: boolean) => setOpen((current) => {
    const copy = new Set(current);
    if (next) copy.add(sectionId);
    else copy.delete(sectionId);
    return copy;
  });

  const submit = async (intent: SubmitIntent, event?: FormEvent) => {
    event?.preventDefault();
    setAttempted(true);
    onAttempt?.();
    setProblem(null);
    const openAt = (keys: string[]) => setOpen((current) => new Set([...current, ...keys.map((k) => sectionOf(k)?.id).filter((v): v is string => Boolean(v))]));
    const refuse = (keys: string[]) => {
      if (keys.length === 0) return false;
      openAt(keys);
      setFocusSummary((n) => n + 1);
      return true;
    };
    if (schemaForm) {
      setBusy(intent);
      const wrong = await schemaForm.submit(event, intent);
      setBusy(null);
      refuse(Object.keys(wrong ?? {}));
      return;
    }
    if (refuse(Object.keys(errors))) return;
    setBusy(intent);
    try {
      await onSubmit!(intent);
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length) {
        onFieldErrors?.(error.fields);
        openAt(Object.keys(error.fields));
      }
      setProblem(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const goTo = (key: string) => {
    const section = sectionOf(key);
    if (section) toggle(section.id, true);
    // Wait for the section to open before focusing its field.
    setTimeout(() => {
      const root = form.current;
      if (!root) return;
      const escaped = key.replace(/["\\]/g, '\\$&');
      const target = root.querySelector<HTMLElement>(`[name="${escaped}"], [id="${escaped}"], [data-field="${escaped}"]`)
        ?? (section ? document.getElementById(`${id}-${section.id}-summary`) : null);
      target?.focus();
      schemaForm?.setFocus(key);
      target?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    }, 200);
  };

  const page = (
    <Box component="form" ref={form} noValidate onSubmit={(e: FormEvent) => void submit('save', e)} sx={{ minWidth: 0 }}>
      <Stack spacing={1.25}>
        {count > 0 && (
          <Alert severity="error" ref={summary} tabIndex={-1} sx={{ alignItems: 'flex-start', '& .MuiAlert-message': { width: '100%' } }}>
            <AlertTitle>{tn(count, 'Fix {{count}} thing before saving', 'Fix {{count}} things before saving')}</AlertTitle>
            <Box component="ul" sx={{ m: 0, pl: 2 }}>
              {Object.entries(visibleErrors).map(([key, message]) => (
                <li key={key}>
                  <Link component="button" type="button" color="inherit" onClick={() => goTo(key)} sx={{ textAlign: 'left', verticalAlign: 'baseline' }}>
                    {(labelOf?.(key) ?? key)}: {message}
                  </Link>
                </li>
              ))}
            </Box>
          </Alert>
        )}
        {sections.length > 1 && (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            <Button size="small" color="inherit" onClick={() => setOpen(new Set(sections.map((s) => s.id)))}>{t('Expand all')}</Button>
            <Button size="small" color="inherit" onClick={() => setOpen(new Set())}>{t('Collapse all')}</Button>
          </Stack>
        )}
        <Box>
          {sections.map((section) => {
            const errorCount = sectionErrorCount(section, visibleErrors);
            const bad = errorCount > 0;
            return (
              <Accordion
                key={section.id}
                expanded={open.has(section.id)}
                onChange={(_, next) => toggle(section.id, next)}
                disableGutters
                slotProps={{ transition: { unmountOnExit: false } }}
                sx={{ borderColor: bad ? 'error.main' : 'divider', '&:before': { display: 'none' } }}
                variant="outlined"
              >
                <AccordionSummary id={`${id}-${section.id}-summary`} aria-controls={`${id}-${section.id}-body`} expandIcon={<ExpandMore color={bad ? 'error' : undefined} />} sx={{ bgcolor: bad ? 'color-mix(in srgb, var(--dash-error) 6%, transparent)' : undefined }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flex: 1, minWidth: 0 }}>
                    {bad && <ErrorOutline color="error" fontSize="small" />}
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography component="span" variant="subtitle2" color={bad ? 'error' : undefined} sx={{ fontWeight: 700 }}>{section.title}</Typography>
                      {section.description && <Typography variant="caption" color="text.secondary" component="div">{section.description}</Typography>}
                    </Box>
                    {bad && <Chip size="small" color="error" label={errorCount === 1 ? '1 error' : `${errorCount} errors`} sx={{ fontWeight: 700 }} />}
                  </Stack>
                </AccordionSummary>
                <AccordionDetails sx={{ pt: 2 }}>{section.content}</AccordionDetails>
              </Accordion>
            );
          })}
        </Box>
        <FormProblem problem={problem} />
        <Paper variant="outlined" sx={{ position: 'sticky', bottom: 0, zIndex: 2, p: 1, display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>{status}</Box>
          {onCancel && <Button color="inherit" onClick={onCancel} disabled={busy !== null}>{t('Cancel')}</Button>}
          {continueLabel && (
            <Button variant="outlined" color="inherit" onClick={() => void submit('continue')} disabled={busy !== null || disabled}>
              {busy === 'continue' ? busyLabel : continueLabel}
            </Button>
          )}
          <Button type="submit" variant="contained" color="inherit" disabled={busy !== null || disabled}>{busy === 'save' ? busyLabel : saveLabel}</Button>
        </Paper>
      </Stack>
    </Box>
  );
  return schemaForm ? <FormScope value={schemaForm}>{page}</FormScope> : page;
}
