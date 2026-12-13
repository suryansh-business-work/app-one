/**
 * The email compose window (Gmail style, not modal): To with its status badge, the connection, a subject that starts
 * as "Regarding <name>", and the body as a saved template (placeholders filled from the lead, rendered 500 ms after a
 * change, previewed in a sandboxed frame), simple text or rich text. Sending queues the email and logs it.
 */
import { EmailStatusBadge, errorMessage, FloatingWindow, HtmlPreview, Loading, notifySuccess, Problem, RichTextEditor, useApi, usePortal } from '@dashapp/platform-ui';
import EmailOutlined from '@mui/icons-material/EmailOutlined';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';
import { composePath, renderEmail, seedValue, sendEmail, textToHtml, type ComposeOptions, type EmailMode, type Rendered } from './api.ts';

/** `subject` / `body` start the window as simple text with that draft (an Ask AI email proposal). */
export type ComposeTarget = { leadId: string; leadName: string; to: string; contactName?: string; subject?: string; body?: string };

export function ComposeWindow({ target, onClose, onSent }: Readonly<{ target: ComposeTarget; onClose: () => void; onSent: () => void }>) {
  const { org } = usePortal();
  const options = useApi<ComposeOptions>(composePath(org.slug, target.leadId));
  const [to, setTo] = useState(target.to);
  const [provider, setProvider] = useState('default');
  const [subject, setSubject] = useState(target.subject ?? `Regarding ${target.leadName}`);
  const [mode, setMode] = useState<EmailMode>(target.body === undefined ? 'template' : 'text');
  const [templateId, setTemplateId] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [text, setText] = useState(target.body ?? '');
  const [rich, setRich] = useState('');
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [rendering, setRendering] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);

  const opts = options.data;
  const template = useMemo(() => opts?.templates.find((t) => t.id === templateId) ?? null, [opts, templateId]);

  const pickTemplate = (id: string) => {
    setTemplateId(id);
    const t = opts?.templates.find((x) => x.id === id);
    if (!t || !opts) return;
    setValues(Object.fromEntries(t.placeholders.map((k) => [k, seedValue(k, opts.variables, t.samples)])));
    setRendered(null);
  };

  useEffect(() => {
    if (mode !== 'template' || !templateId) return undefined;
    const c = new AbortController();
    const timer = setTimeout(() => {
      setRendering(true);
      renderEmail(org.slug, target.leadId, templateId, values, c.signal)
        .then((r) => setRendered(r))
        .catch((e: unknown) => { if (!c.signal.aborted) setRendered({ subject: '', html: '', errors: [errorMessage(e)], attachments: [] }); })
        .finally(() => { if (!c.signal.aborted) setRendering(false); });
    }, 500);
    return () => { clearTimeout(timer); c.abort(); };
  }, [mode, templateId, values, org.slug, target.leadId]);

  const send = async () => {
    setProblem(null);
    setFieldErrors({});
    setSending(true);
    try {
      const body = mode === 'text' ? text : mode === 'rich' ? rich : '';
      const r = await sendEmail(org.slug, target.leadId, {
        to: to.trim(), contactName: target.contactName, mode, template: mode === 'template' ? templateId : undefined,
        values: mode === 'template' ? values : undefined, subject: subject.trim(), body, provider,
      });
      notifySuccess(r.message || 'Email queued.');
      onSent();
      onClose();
    } catch (e) {
      const fields = (e as { fields?: Record<string, string> }).fields;
      if (fields) setFieldErrors(fields);
      setProblem(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  const ready = to.trim() !== '' && (mode === 'template' ? Boolean(templateId) : mode === 'text' ? text.trim() !== '' : rich.trim() !== '');

  return (
    <FloatingWindow title={`Email · ${target.leadName}`} icon={<EmailOutlined fontSize="small" />} onClose={onClose} width={560} height={680}>
      {options.loading && !opts && <Loading />}
      {options.error && !opts && <Problem error={options.error} retry={options.reload} />}
      {opts && (
        <Stack spacing={1.5} sx={{ p: 1.5 }}>
          <TextField
            select
            size="small"
            label="Send through"
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            disabled={opts.providers.length === 0}
            helperText={opts.providers.length === 0 ? 'No active providers' : undefined}
          >
            {opts.providers.map((p) => <MenuItem key={p.id} value={p.id}>{p.isDefault ? `${p.name} · default` : p.name}</MenuItem>)}
          </TextField>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Autocomplete
              freeSolo
              options={opts.to}
              value={to}
              onInputChange={(_, v) => setTo(v)}
              sx={{ flexGrow: 1 }}
              renderInput={(params) => <TextField {...params} size="small" label="To (email)" error={Boolean(fieldErrors.to)} helperText={fieldErrors.to} />}
            />
            <EmailStatusBadge email={to.trim() || null} />
          </Stack>
          <TextField size="small" label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} error={Boolean(fieldErrors.subject)} helperText={fieldErrors.subject} />
          <ToggleButtonGroup exclusive size="small" value={mode} onChange={(_, v: EmailMode | null) => v && setMode(v)} aria-label="Email content type">
            <ToggleButton value="template">Template</ToggleButton>
            <ToggleButton value="text">Simple Text</ToggleButton>
            <ToggleButton value="rich">Rich Text</ToggleButton>
          </ToggleButtonGroup>

          {mode === 'template' && (
            <Stack spacing={1.5}>
              {opts.templates.length === 0 ? (
                <Alert severity="info">No active templates — create one under Email Templates.</Alert>
              ) : (
                <TextField select size="small" label="Template" value={templateId} onChange={(e) => pickTemplate(e.target.value)} helperText={fieldErrors.template ?? (templateId ? undefined : 'Pick a saved template.')} error={Boolean(fieldErrors.template)}>
                  {opts.templates.map((t) => <MenuItem key={t.id} value={t.id}>{t.name || 'Untitled template'}</MenuItem>)}
                </TextField>
              )}
              {template && template.placeholders.length > 0 && (
                <Stack spacing={1}>
                  <Typography variant="subtitle2">Variable values (auto-filled from this lead — edit if needed)</Typography>
                  {template.placeholders.map((k) => (
                    <TextField key={k} size="small" label={k} value={values[k] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} />
                  ))}
                </Stack>
              )}
              {template && template.attachments > 0 && (
                <Typography variant="body2" color="text.secondary">{template.attachments} attachment{template.attachments === 1 ? '' : 's'} will be sent.</Typography>
              )}
              {templateId && (
                <HtmlPreview title="Preview" html={rendered?.html ?? ''} loading={rendering && !rendered} error={rendered && rendered.errors.length && !rendered.html ? rendered.errors.join(' ') : null} height={320} />
              )}
            </Stack>
          )}
          {mode === 'text' && (
            <TextField label="Message" multiline minRows={8} value={text} onChange={(e) => setText(e.target.value)} error={Boolean(fieldErrors.body)} helperText={fieldErrors.body ?? (text ? `Sent as: ${textToHtml(text).length} characters of HTML` : undefined)} />
          )}
          {mode === 'rich' && (
            <RichTextEditor label="Message" value={rich} onChange={setRich} minHeight={200} error={Boolean(fieldErrors.body)} helperText={fieldErrors.body} />
          )}
          {problem && <Alert severity="error">{problem}</Alert>}
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={onClose} disabled={sending}>Cancel</Button>
            <Button variant="contained" onClick={() => void send()} disabled={sending || !ready}>{sending ? 'Sending…' : 'Send email'}</Button>
          </Stack>
        </Stack>
      )}
    </FloatingWindow>
  );
}
