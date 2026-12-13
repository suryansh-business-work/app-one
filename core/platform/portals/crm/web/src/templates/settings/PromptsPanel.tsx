/**
 * Prompt Injection: the two prompts behind "Seed MJML with AI" and "Create / update with AI" (CRM only), each with
 * its placeholders, a character count, save and reset. Duncit's `PromptsPanel`.
 */
import { Card, Loading, notifyError, notifySuccess, Problem, useConfirm, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState } from 'react';
import { getPrompts, resetPrompt, savePrompt, type AiPrompt } from '../api.ts';

const COPY: Record<string, { title: string; hint: string }> = {
  'crm.email_mjml': { title: 'Instructions for the AI', hint: 'How the AI writes: layout, tone and the rules every email follows.' },
  'crm.email_mjml.user': { title: 'Request format', hint: "How a request, the audience, brand images and the current template reach the AI." },
};

/** Why a prompt text cannot be saved, or null. */
export function promptProblem(text: string, prompt: Pick<AiPrompt, 'required' | 'maxLength'>): string | null {
  if (!text.trim()) return 'The prompt cannot be empty';
  if (text.length > prompt.maxLength) return `Keep the prompt under ${prompt.maxLength} characters`;
  const missing = prompt.required.filter((name) => !new RegExp(`\\{\\{\\s*${name.replace(/[.]/g, '\\.')}\\s*\\}\\}`).test(text));
  if (missing.length) return `Keep ${missing.map((m) => `{{${m}}}`).join(', ')} in the prompt; the CRM fills them in.`;
  return null;
}

function PromptCard({ prompt, canManage, onChange }: Readonly<{ prompt: AiPrompt; canManage: boolean; onChange: (p: AiPrompt) => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [text, setText] = useState(prompt.content);
  const [busy, setBusy] = useState(false);
  useEffect(() => setText(prompt.content), [prompt.content]);
  const copy = COPY[prompt.key] ?? { title: prompt.name, hint: prompt.description };
  const problem = promptProblem(text, prompt);
  const dirty = text !== prompt.content;

  const save = async () => {
    if (problem) return;
    setBusy(true);
    try {
      onChange(await savePrompt(org.slug, prompt.key, text, prompt.version));
      notifySuccess('Prompt saved');
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Saving failed');
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    const yes = await confirm({ title: 'Reset this prompt?', message: 'Your edits to this prompt are replaced with the shipped default.', confirmLabel: 'Reset to default', destructive: true });
    if (!yes) return;
    setBusy(true);
    try {
      onChange(await resetPrompt(org.slug, prompt.key));
      notifySuccess('Prompt reset to default');
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Resetting failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={copy.title} action={prompt.isDefault ? <Chip size="small" label="Default" /> : <Chip size="small" color="primary" label="Edited" />}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{copy.hint}</Typography>
      {prompt.placeholders.length > 0 && (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, mb: 1 }} aria-label={`Placeholders of ${copy.title}`}>
          {prompt.placeholders.map((p) => (
            <Tooltip key={p} title={prompt.required.includes(p) ? 'Required: the CRM fills it in, so keep it in the text.' : 'Optional: the CRM fills it in when it is used.'}>
              <Chip size="small" variant={prompt.required.includes(p) ? 'filled' : 'outlined'} label={`{{${p}}}`} sx={{ fontFamily: 'monospace' }} />
            </Tooltip>
          ))}
        </Stack>
      )}
      <TextField
        label="Prompt" fullWidth multiline minRows={prompt.role === 'system' ? 12 : 6} maxRows={28} value={text} disabled={!canManage || busy}
        onChange={(e) => setText(e.target.value)}
        error={dirty && Boolean(problem)}
        helperText={dirty && problem ? problem : `${text.length} / ${prompt.maxLength} characters`}
        slotProps={{ htmlInput: { 'aria-label': copy.title, style: { fontFamily: 'monospace', fontSize: 13 } } }}
      />
      {canManage && (
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', mt: 1 }}>
          <Button color="inherit" disabled={busy || prompt.isDefault} onClick={() => void reset()}>Reset to default</Button>
          <Button variant="contained" disabled={busy || !dirty || Boolean(problem)} onClick={() => void save()}>Save prompt</Button>
        </Stack>
      )}
    </Card>
  );
}

export function PromptsPanel() {
  const { org } = usePortal();
  const [data, setData] = useState<{ prompts: AiPrompt[]; canManage: boolean } | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await getPrompts(org.slug));
    } catch (e) {
      setError(e instanceof Error ? e : new Error('Loading failed'));
    }
  }, [org.slug]);
  useEffect(() => { void load(); }, [load]);

  if (error) return <Problem error={error} retry={() => void load()} />;
  if (!data) return <Loading label="Loading prompts" />;
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        These instructions run behind "Seed MJML with AI" and "Create / update with AI" in the CRM only. Other portals use their own.
      </Typography>
      {data.prompts.length === 0 && <Alert severity="warning">The CRM email prompts are not set up on this server yet. Try again in a minute.</Alert>}
      {data.prompts.map((p) => (
        <PromptCard key={p.key} prompt={p} canManage={data.canManage} onChange={(next) => setData({ ...data, prompts: data.prompts.map((x) => (x.key === next.key ? { ...next, maxLength: p.maxLength } : x)) })} />
      ))}
    </Stack>
  );
}
