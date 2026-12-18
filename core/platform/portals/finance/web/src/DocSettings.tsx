/**
 * Invoice settings: whose name the documents carry, how invoices are numbered, the tax rates and terms they offer,
 * when late ones are reminded, and the words of every document, with a live sample beside them.
 */
import { Card, errorMessage, notifyError, notifySuccess, RepeatingRows, SectionHeader, useApi, useDebounced, usePortal, zodErrors, z, ApiError } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import { useEffect, useState, type ReactNode } from 'react';
import { docSettingsPath, previewDocument, saveDocSettings, type DocSettings as Settings, type DocSettingsAnswer, type PaperData, type Template } from './billing.ts';
import { Loading, Problem, ReadOnlyNote, useManager } from './common.tsx';
import { Field } from './Field.tsx';
import { PaperView } from './Paper.tsx';

type RateDraft = { id: string; name: string; pct: string; parts: string };
type Draft = Omit<Settings, 'taxRates' | 'reminderDays'> & { taxRates: RateDraft[]; reminderDays: string };

const MONTHS = [{ value: '0', label: 'Never' }, ...['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, i) => ({ value: String(i + 1), label: `Every ${m}` }))];
const EMPTY: Template = { heading: '', terms: '', footer: '', note: '' };
const words = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export const draftOf = (s: Settings): Draft => ({
  ...s,
  taxRates: s.taxRates.map((r) => ({ id: r.id, name: r.name, pct: String(r.pct), parts: r.parts.map((p) => `${p.name} ${p.pct}`).join(', ') })),
  reminderDays: s.reminderDays.join(', '),
});

const typed = z.object({
  reminderDays: z.string().refine((s) => words(s).every((d) => /^-?\d{1,3}$/.test(d)), 'Write whole days with commas between, like -3, 1, 7.'),
  taxRates: z.array(z.object({ parts: z.string().refine((s) => words(s).every((p) => /^.+\s\d+(\.\d+)?$/.test(p)), 'Write each part with its percentage, like CGST 9, SGST 9.') })),
});

/** The draft as the server takes it, or what is mistyped in the two lists written as text. */
export function settingsOf(d: Draft): { settings: Settings; errors: null } | { settings: null; errors: Record<string, string> } {
  const checked = typed.safeParse(d);
  if (!checked.success) return { settings: null, errors: zodErrors(checked.error) };
  return {
    errors: null,
    settings: {
      ...d,
      reminderDays: words(d.reminderDays).map(Number),
      taxRates: d.taxRates.map((r) => ({
        id: r.id, name: r.name, pct: Number(r.pct),
        parts: words(r.parts).map((p) => ({ name: p.slice(0, p.lastIndexOf(' ')).trim(), pct: Number(p.slice(p.lastIndexOf(' ') + 1)) })),
      })),
    },
  };
}

export function DocSettings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const loaded = useApi<DocSettingsAnswer>(docSettingsPath(org.slug));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="How invoices, receipts and payment statements look, are numbered and remind." />
      {loaded.error ? <Problem error={loaded.error} retry={loaded.reload} /> : !loaded.data ? <Loading /> : <Form key={loaded.data.version} answer={loaded.data} reload={loaded.reload} />}
    </Stack>
  );
}

function Form({ answer, reload }: Readonly<{ answer: DocSettingsAnswer; reload: () => void }>) {
  const { org } = usePortal();
  const manager = useManager();
  const [draft, setDraft] = useState(() => draftOf(answer.settings));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState('invoice');
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const save = async () => {
    const made = settingsOf(draft);
    setErrors(made.errors ?? {});
    if (!made.settings) return;
    setBusy(true);
    try {
      await saveDocSettings(org.slug, made.settings, answer.version);
      notifySuccess('Saved. New documents use these settings.');
      reload();
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(error.fields);
        setStale(error.status === 409);
      }
      notifyError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  type TextKey = 'businessName' | 'address' | 'supportEmail' | 'supportPhone' | 'invoicePrefix' | 'payInstructions' | 'reminderDays';
  const text = (key: TextKey, label: string, help?: string, rows?: number) => <Field label={label} value={draft[key]} onChange={(v) => set(key, v)} error={errors[key]} help={help} rows={rows} disabled={!manager} />;
  const number = (key: 'numberDigits' | 'paymentTermsDays', label: string) => <Field label={label} type="number" value={String(draft[key])} onChange={(v) => set(key, Number(v))} error={errors[key]} disabled={!manager} />;
  const toggle = (key: 'taxInclusive' | 'roundTotal' | 'remindersOn' | 'notifyPayees', label: string) => (
    <FormControlLabel control={<Switch checked={draft[key]} disabled={!manager} onChange={(e) => set(key, e.target.checked)} />} label={label} />
  );
  const card = (name: string, children: ReactNode) => <Card title={name}><Stack spacing={1.5}>{children}</Stack></Card>;
  const current = draft.templates[kind] ?? EMPTY;
  const part = (key: keyof Template, label: string, rows?: number, help?: string) => (
    <Field label={label} value={current[key]} rows={rows} help={help} error={errors[`templates.${kind}.${key}`]} disabled={!manager} onChange={(v) => set('templates', { ...draft.templates, [kind]: { ...current, [key]: v } })} />
  );

  return (
    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
      <Stack spacing={2}>
        {!manager && <ReadOnlyNote />}
        {stale && <Alert severity="warning" action={<Button color="inherit" size="small" onClick={reload}>Load the newest</Button>}>Someone else saved these settings. Load them and make your change again.</Alert>}
        {card('Business', <>
          {text('businessName', 'Business name', `Empty: ${answer.business}.`)}
          {text('address', 'Address', undefined, 2)}
          {text('supportEmail', 'Email for questions')}
          {text('supportPhone', 'Phone for questions')}
          {text('payInstructions', 'How to pay', 'Shown on every invoice: the account or link to pay to.', 3)}
        </>)}
        {card('Numbers', <>
          {text('invoicePrefix', 'Invoice prefix', `The first number in a series looks like ${answer.nextNumber}.`)}
          <Field label="Start again from 1" value={String(draft.yearStartMonth)} onChange={(v) => set('yearStartMonth', Number(v))} options={MONTHS} error={errors.yearStartMonth} disabled={!manager} />
          {number('numberDigits', 'Digits')}
          {number('paymentTermsDays', 'Days to pay')}
        </>)}
        {card('Tax and rounding', <>
          <RepeatingRows
            label="Tax rates" rows={draft.taxRates} onChange={(rates) => set('taxRates', rates)} newRow={() => ({ id: '', name: '', pct: '', parts: '' })} prefix="taxRates" errors={errors} error={errors.taxRates} max={30} addLabel="Add tax rate" disabled={!manager}
            renderRow={(r, { errors: e, set: put }) => (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                <Field label="Name" value={r.name} onChange={(v) => put('name', v)} error={e.name} disabled={!manager} />
                <Field label="Rate (%)" type="number" value={r.pct} onChange={(v) => put('pct', v)} error={e.pct} disabled={!manager} />
                <Field label="Parts" value={r.parts} onChange={(v) => put('parts', v)} error={e.parts} help="Like CGST 9, SGST 9. Empty for one tax." disabled={!manager} />
              </Stack>
            )}
          />
          {toggle('taxInclusive', 'New invoices have the tax inside the price')}
          {toggle('roundTotal', 'Round totals to a whole amount')}
        </>)}
        {card('Emails', <>
          {toggle('remindersOn', 'Remind customers of unpaid invoices')}
          {text('reminderDays', 'Remind on these days', 'Days from the due date: -3 is 3 days before, 7 is a week late.')}
          {toggle('notifyPayees', 'Tell payees when a payment is approved, sent or failed')}
        </>)}
        {card('Words', <>
          <Field label="Document" value={kind} onChange={setKind} options={answer.kinds.map((k) => ({ value: k.id, label: k.label }))} />
          {part('heading', 'Heading', undefined, `Empty: ${answer.kinds.find((k) => k.id === kind)!.heading}.`)}
          {part('terms', 'Terms', 3)}
          {part('footer', 'Footer')}
          {part('note', 'Message in its email', 2)}
        </>)}
        {manager && <Box><Button variant="contained" color="inherit" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save settings'}</Button></Box>}
      </Stack>
      <Sample org={org.slug} kind={kind} draft={draft} />
    </Box>
  );
}

/** The document with the words being typed, made by the server like the real one. */
function Sample({ org, kind, draft }: Readonly<{ org: string; kind: string; draft: Draft }>) {
  const ready = useDebounced(draft, 500);
  const [paper, setPaper] = useState<PaperData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const made = settingsOf(ready);
    if (!made.settings) return undefined;
    let live = true;
    previewDocument(org, kind, made.settings).then(
      (a) => { if (live) { setPaper(a.paper); setProblem(null); } },
      (e: unknown) => { if (live) setProblem(errorMessage(e)); },
    );
    return () => { live = false; };
  }, [org, kind, ready]);
  return (
    <Card title="Sample">
      {problem && <Alert severity="warning">{problem}</Alert>}
      {paper ? <PaperView paper={paper} /> : !problem && <Loading />}
    </Card>
  );
}
