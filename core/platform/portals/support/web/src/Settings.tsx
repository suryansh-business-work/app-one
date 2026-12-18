/**
 * Support settings: first-reply times by priority, the reopen window and the time zone it is counted in, what
 * customers get (WhatsApp updates, the public help page, the AI check of callback reasons), the Report a Problem form (categories, prompt, minimum length, screenshots) and the rules for learnings. Everyone
 * sees them; owners and admins change them.
 */
import { ApiError, Card, check, CodeBlock, errorMessage, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import FormHelperText from '@mui/material/FormHelperText';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { saveSettings, settingsPath, type SupportSettings } from './api.ts';
import { Loading, Problem } from './common.tsx';
import { settingsSchema, VIDEO_FORMATS } from './schemas.ts';

type Row = { key: string | null; label: string; active: boolean };
type Draft = {
  slaUrgentHours: string;
  slaHighHours: string;
  slaMediumHours: string;
  slaLowHours: string;
  reopenDays: string;
  utcOffsetMinutes: string;
  chatWelcome: string;
  helpExtras: string[];
  problemQuestion: string;
  problemHint: string;
  problemMinLength: string;
  problemScreenshots: boolean;
  problemMaxScreenshots: string;
  learningMaxVideoMb: string;
  learningFormats: string[];
  learningMinSeconds: string;
  learningMaxSeconds: string;
  switches: Record<string, boolean>;
  categories: Row[];
};

const CUSTOMER_SWITCHES: Array<[string, string, string]> = [
  ['customerWhatsapp', 'Also tell customers by WhatsApp', 'Ticket updates go to their phone number as well as their email. WhatsApp is connected in Integrations.'],
  ['publicHelp', 'Public help page', 'Anyone can read the FAQs and published articles, ask a question, report a problem or ask for a call.'],
  ['callbackAiCheck', 'AI checks callback reasons', 'When a reason on the help page is unclear, the customer is asked to say more.'],
];
/** What the help page can also offer. */
const EXTRAS: Array<[string, string, string]> = [
  ['chat', 'Live chat', 'Visitors chat with the team on the help page, and on your own website with the chat button.'],
  ['tickets', 'My tickets', 'Customers get a personal link to read and answer their tickets. Emails about a ticket carry one too.'],
  ['sos', 'Urgent help', 'Someone in trouble sends an alert with their place. It rings on every open Support page until a colleague takes it.'],
];
const SWITCHES: Array<[string, string]> = [
  ['learningThumbnail', 'A thumbnail is required'],
  ['learningDescription', 'A description is required'],
  ['learningVertical', 'Videos must be vertical'],
  ['learningComments', 'Comments'],
  ['learningShare', 'Sharing'],
  ['learningDownload', 'Downloads'],
  ['learningSave', 'Saving'],
  ['learningRating', 'Helpful / not helpful'],
  ['learningInsights', 'Insights'],
];

export function draftOf(s: SupportSettings): Draft {
  const l = s.learning;
  return {
    slaUrgentHours: String(s.sla.urgent),
    slaHighHours: String(s.sla.high),
    slaMediumHours: String(s.sla.medium),
    slaLowHours: String(s.sla.low),
    reopenDays: String(s.reopenDays),
    utcOffsetMinutes: String(s.utcOffsetMinutes),
    chatWelcome: s.chatWelcome,
    helpExtras: s.helpExtras,
    problemQuestion: s.problem.question,
    problemHint: s.problem.hint,
    problemMinLength: String(s.problem.minLength),
    problemScreenshots: s.problem.screenshots,
    problemMaxScreenshots: String(s.problem.maxScreenshots),
    learningMaxVideoMb: String(l.maxVideoMb),
    learningFormats: l.formats,
    learningMinSeconds: String(l.minSeconds),
    learningMaxSeconds: String(l.maxSeconds),
    switches: {
      customerWhatsapp: s.customerWhatsapp, publicHelp: s.publicHelp, callbackAiCheck: s.callbackAiCheck, chatAi: s.chatAi,
      learningThumbnail: l.thumbnail, learningDescription: l.description, learningVertical: l.vertical, learningComments: l.comments,
      learningShare: l.share, learningDownload: l.download, learningSave: l.save, learningRating: l.rating, learningInsights: l.insights,
    },
    categories: s.problem.categories.map((c) => ({ key: c.key, label: c.label, active: c.active })),
  };
}

/** What the server takes: numbers as numbers, categories in their order. */
export function bodyOf(d: Draft): Record<string, unknown> {
  return {
    slaUrgentHours: Number(d.slaUrgentHours),
    slaHighHours: Number(d.slaHighHours),
    slaMediumHours: Number(d.slaMediumHours),
    slaLowHours: Number(d.slaLowHours),
    reopenDays: Number(d.reopenDays),
    utcOffsetMinutes: Number(d.utcOffsetMinutes),
    chatWelcome: d.chatWelcome.trim(),
    helpExtras: d.helpExtras,
    problemQuestion: d.problemQuestion.trim(),
    problemHint: d.problemHint.trim(),
    problemMinLength: Number(d.problemMinLength),
    problemScreenshots: d.problemScreenshots,
    problemMaxScreenshots: Number(d.problemMaxScreenshots),
    problemCategories: d.categories.map((c, i) => ({ ...(c.key ? { key: c.key } : {}), label: c.label.trim(), active: c.active, sortOrder: i })),
    learningMaxVideoMb: Number(d.learningMaxVideoMb),
    learningFormats: d.learningFormats,
    learningMinSeconds: Number(d.learningMinSeconds),
    learningMaxSeconds: Number(d.learningMaxSeconds),
    ...d.switches,
  };
}

/** The line an organization puts on its own website to get the chat button (web/public/chat.js). */
export const chatTag = (origin: string, org: string) => `<script defer src="${origin}/chat.js" data-org="${org}"></script>`;

export function Settings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const loaded = useApi<SupportSettings>(settingsPath(org.slug));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (loaded.data) setDraft(draftOf(loaded.data));
  }, [loaded.data]);

  if (!loaded.data || !draft) return loaded.error && !loaded.loading ? <Problem error={loaded.error} retry={loaded.reload} /> : <Loading />;
  const readOnly = !loaded.data.canEdit;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setSaved(false);
    setDraft({ ...draft, [key]: value });
  };
  const num = (key: keyof Draft, label: string, help?: string) => (
    <TextField
      label={label}
      type="number"
      size="small"
      value={draft[key] as string}
      onChange={(e) => set(key, e.target.value as never)}
      error={Boolean(errors[key])}
      helperText={errors[key] ?? help}
      disabled={readOnly}
      fullWidth
    />
  );
  const setRow = (i: number, row: Partial<Row>) => set('categories', draft.categories.map((c, j) => (j === i ? { ...c, ...row } : c)));

  const save = async () => {
    const checked = check(settingsSchema, draft);
    const rows = draft.categories.filter((c) => c.label.trim());
    const errs = { ...checked.errors };
    if (rows.length === 0) errs.problemCategories = 'Keep at least one category';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setProblem(null);
    setBusy(true);
    try {
      const next = await saveSettings(org.slug, bodyOf({ ...draft, categories: rows }));
      setDraft(draftOf(next));
      setSaved(true);
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Response times, the reopen window, the Report a Problem form and the rules for learnings."
        actions={!readOnly && <Button variant="contained" color="inherit" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save settings'}</Button>}
      />
      {readOnly && <Alert severity="info">Only owners and admins change these settings.</Alert>}
      {problem && <Alert severity="error">{problem}</Alert>}
      {saved && <Alert severity="success">Settings saved.</Alert>}
      <Card title="First-reply time by priority (hours)">
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
          {num('slaUrgentHours', 'Urgent')}
          {num('slaHighHours', 'High')}
          {num('slaMediumHours', 'Medium')}
          {num('slaLowHours', 'Low')}
        </Box>
      </Card>
      <Card title="Reopening">
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
          {num('reopenDays', 'Days a resolved ticket or closed chat can be reopened', 'Whole calendar days after the day it was resolved.')}
          {num('utcOffsetMinutes', 'Time zone (minutes from UTC)', 'India is 330.')}
        </Box>
      </Card>
      <Card title="Customers">
        <Stack spacing={1}>
          {CUSTOMER_SWITCHES.map(([key, label, help]) => (
            <Box key={key}>
              <FormControlLabel label={label} control={<Switch checked={draft.switches[key]!} disabled={readOnly} onChange={(e) => set('switches', { ...draft.switches, [key]: e.target.checked })} />} />
              <FormHelperText sx={{ mt: 0 }}>{help}</FormHelperText>
            </Box>
          ))}
          {draft.switches.publicHelp && (
            <>
              <Typography variant="subtitle2">The help page also offers</Typography>
              {EXTRAS.map(([key, label, help]) => (
                <Box key={key}>
                  <FormControlLabel
                    label={label}
                    control={<Checkbox checked={draft.helpExtras.includes(key)} disabled={readOnly} onChange={(e) => set('helpExtras', EXTRAS.map(([k]) => k).filter((k) => (k === key ? e.target.checked : draft.helpExtras.includes(k))))} />}
                  />
                  <FormHelperText sx={{ mt: 0 }}>{help}</FormHelperText>
                </Box>
              ))}
              <Link href={`/help/${org.slug}`} target="_blank" rel="noreferrer" variant="body2">Open the help page</Link>
            </>
          )}
        </Stack>
      </Card>
      {draft.switches.publicHelp && draft.helpExtras.includes('chat') && (
        <Card title="Live chat with visitors">
          <Stack spacing={1.5}>
            <TextField label="First line of the chat" size="small" value={draft.chatWelcome} onChange={(e) => set('chatWelcome', e.target.value)} error={Boolean(errors.chatWelcome)} helperText={errors.chatWelcome} disabled={readOnly} />
            <Box>
              <FormControlLabel label="AI answers chats first" control={<Switch checked={draft.switches.chatAi!} disabled={readOnly} onChange={(e) => set('switches', { ...draft.switches, chatAi: e.target.checked })} />} />
              <FormHelperText sx={{ mt: 0 }}>It answers from the FAQs and published articles, and gives the chat to the team when it cannot help or the visitor asks for a person.</FormHelperText>
            </Box>
            <Box>
              <Typography variant="subtitle2">Chat button for your website</Typography>
              <Typography variant="body2" color="text.secondary">Put this line at the end of every page.</Typography>
              <CodeBlock label="Chat button code" text={chatTag(window.location.origin, org.slug)} />
            </Box>
          </Stack>
        </Card>
      )}
      <Card title="Report a Problem form">
        <Stack spacing={1.5}>
          <Typography variant="subtitle2">Categories</Typography>
          {draft.categories.map((c, i) => (
            <Stack key={c.key ?? `new-${i}`} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <TextField label={`Category ${i + 1}`} size="small" value={c.label} onChange={(e) => setRow(i, { label: e.target.value })} disabled={readOnly} sx={{ flex: 1 }} />
              <FormControlLabel control={<Switch checked={c.active} onChange={(e) => setRow(i, { active: e.target.checked })} disabled={readOnly} />} label="Shown" />
              {!readOnly && <Button size="small" color="inherit" onClick={() => set('categories', draft.categories.filter((_, j) => j !== i))}>Remove</Button>}
            </Stack>
          ))}
          {errors.problemCategories && <FormHelperText error>{errors.problemCategories}</FormHelperText>}
          {!readOnly && <Box><Button size="small" onClick={() => set('categories', [...draft.categories, { key: null, label: '', active: true }])}>Add category</Button></Box>}
          <TextField label="Question" size="small" value={draft.problemQuestion} onChange={(e) => set('problemQuestion', e.target.value)} error={Boolean(errors.problemQuestion)} helperText={errors.problemQuestion} disabled={readOnly} />
          <TextField label="Hint under the message box" size="small" value={draft.problemHint} onChange={(e) => set('problemHint', e.target.value)} error={Boolean(errors.problemHint)} helperText={errors.problemHint} disabled={readOnly} />
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr 1fr' }, alignItems: 'center' }}>
            {num('problemMinLength', 'Fewest characters')}
            <FormControlLabel control={<Switch checked={draft.problemScreenshots} onChange={(e) => set('problemScreenshots', e.target.checked)} disabled={readOnly} />} label="Allow screenshots" />
            {num('problemMaxScreenshots', 'Most screenshots')}
          </Box>
        </Stack>
      </Card>
      <Card title="Learnings">
        <Stack spacing={1.5}>
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}>
            {num('learningMaxVideoMb', 'Largest video (MB)')}
            {num('learningMinSeconds', 'Shortest video (seconds)')}
            {num('learningMaxSeconds', 'Longest video (seconds)')}
          </Box>
          <Box>
            <Typography variant="subtitle2">Video formats</Typography>
            <FormGroup row>
              {VIDEO_FORMATS.map((f) => (
                <FormControlLabel
                  key={f}
                  label={f}
                  control={<Checkbox checked={draft.learningFormats.includes(f)} disabled={readOnly} onChange={(e) => set('learningFormats', e.target.checked ? VIDEO_FORMATS.filter((x) => x === f || draft.learningFormats.includes(x)) : draft.learningFormats.filter((x) => x !== f))} />}
                />
              ))}
            </FormGroup>
            {errors.learningFormats && <FormHelperText error>{errors.learningFormats}</FormHelperText>}
          </Box>
          <FormGroup>
            {SWITCHES.map(([key, label]) => (
              <FormControlLabel key={key} label={label} control={<Switch checked={draft.switches[key] ?? false} disabled={readOnly} onChange={(e) => set('switches', { ...draft.switches, [key]: e.target.checked })} />} />
            ))}
          </FormGroup>
        </Stack>
      </Card>
    </Stack>
  );
}
