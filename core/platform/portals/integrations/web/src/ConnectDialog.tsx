import { ApiError, errorMessage } from '@dashapp/platform-ui';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  Link,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { useState, type FormEvent } from 'react';
import catalog from '../../../../catalog/apps.json';
import { createConnection, updateConnection } from './api.ts';
import { ProviderIcon } from './ProviderIcon.tsx';
import type { Connection, Provider, ProviderField, Slot } from './types.ts';

/** Portals that can send through a connection (every catalog portal but this one). */
const PORTALS = catalog.apps.filter((app) => app.id !== 'integrations').map((app) => ({ id: app.id, name: app.name }));

type Props = Readonly<{
  org: string;
  provider: Provider;
  /** The slot it fills: its default is the one connection the portals use there. */
  slot: Slot | undefined;
  redirectUri: string;
  /** The connection being edited; absent to add one. */
  connection?: Connection;
  onClose: () => void;
  /** Called with the saved connection. */
  onSaved: (connection: Connection) => void;
}>;

function initialValues(provider: Provider, connection?: Connection): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of provider.fields) {
    values[field.key] = field.secret ? '' : (connection?.config[field.key] ?? field.default ?? '');
  }
  return values;
}

/** "mail.example.com": no scheme, path or space. */
const HOST = /^(?=.{1,253}$)([\p{L}\p{N}]([\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+[\p{L}\p{N}]([\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?$/u;

function isJsonObject(v: string): boolean {
  try {
    const data: unknown = JSON.parse(v);
    return typeof data === 'object' && data !== null && !Array.isArray(data);
  } catch {
    return false;
  }
}

/** What a kind of field takes, in the server's words (store.rs), so a slip shows before anything is sent. */
const KINDS: Record<string, { ok: (v: string) => boolean; say: string } | undefined> = {
  email: {
    // "Acme <hi@acme.com>" is fine too.
    ok: (v) => {
      const [user, host, more] = v.replace(/^.*<(.*)>$/, '$1').trim().split('@');
      return !!user && !/\s/.test(user) && more === undefined && HOST.test(host ?? '');
    },
    say: 'Enter an email address.',
  },
  phone: { ok: (v) => /^[\d+\-() ]+$/.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, '')), say: 'Enter a phone number with its country code.' },
  host: { ok: (v) => v === 'localhost' || HOST.test(v) || /^[\da-f:]*:[\da-f:.]*$/i.test(v), say: 'Enter a server name like mail.example.com, without https://.' },
  json: { ok: isJsonObject, say: 'Paste the whole JSON file.' },
};

/** The keyboard a field opens on phones, and the browser's own check. "Name <address>" is not a plain email input. */
const INPUT_TYPE: Record<string, string | undefined> = { number: 'number', url: 'url', phone: 'tel' };

/**
 * The problem with a provider field's value, if any. A provider `pattern` (`^pk\.`) is a JavaScript RegExp tested
 * against the value, like the server does; the HTML `pattern` attribute would demand a whole-value match instead.
 * Blank values pass: a blank secret keeps the saved one, and required fields are checked by the form.
 */
export function fieldProblem(field: ProviderField, value: string): string | undefined {
  const v = value.trim();
  if (!v) return undefined;
  const shape = KINDS[field.type ?? ''];
  if (shape && !shape.ok(v)) return shape.say;
  if (!field.pattern) return undefined;
  let re: RegExp;
  try {
    re = new RegExp(field.pattern);
  } catch {
    return undefined; // The server checks it anyway.
  }
  return re.test(v) ? undefined : `${field.label} does not look right.`;
}

function FieldInput({
  field,
  value,
  saved,
  error,
  onChange,
}: Readonly<{ field: ProviderField; value: string; saved: boolean; error?: string; onChange: (value: string) => void }>) {
  const help = error ?? (saved ? 'Saved. Leave blank to keep it.' : field.help);
  if (field.type === 'select') {
    return (
      <TextField select label={field.label} value={value} onChange={(e) => onChange(e.target.value)} required={field.required} error={!!error} helperText={help} fullWidth>
        {(field.options ?? []).map((option) => (
          <MenuItem key={option} value={option}>
            {option}
          </MenuItem>
        ))}
      </TextField>
    );
  }
  if (field.type === 'json') {
    // A key file is pasted whole: one line of dots would hide that half of it is missing.
    return (
      <TextField
        label={field.label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={field.required && !saved}
        multiline
        minRows={3}
        maxRows={8}
        placeholder={saved ? '••••••••' : field.placeholder}
        error={!!error}
        helperText={help}
        slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off' } }}
        fullWidth
      />
    );
  }
  return (
    <TextField
      label={field.label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required={field.required && !saved}
      type={field.secret ? 'password' : (INPUT_TYPE[field.type ?? ''] ?? 'text')}
      placeholder={saved ? '••••••••' : field.placeholder}
      autoComplete={field.secret ? 'new-password' : 'off'}
      error={!!error}
      helperText={help}
      slotProps={{ htmlInput: { spellCheck: false } }}
      fullWidth
    />
  );
}

/** Adds or edits a connection: the provider's own fields, which portals may use it and whether it is the default. */
export function ConnectDialog({ org, provider, slot, redirectUri, connection, onClose, onSaved }: Props) {
  const [name, setName] = useState(connection?.name ?? provider.name);
  const [values, setValues] = useState(() => initialValues(provider, connection));
  const [portals, setPortals] = useState<string[]>(connection?.portals ?? []);
  const [notes, setNotes] = useState(connection?.notes ?? '');
  const [isDefault, setIsDefault] = useState(connection?.isDefault ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const togglePortal = (id: string) => setPortals((list) => (list.includes(id) ? list.filter((p) => p !== id) : [...list, id]));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problems: Record<string, string> = {};
    for (const field of provider.fields) {
      const problem = fieldProblem(field, values[field.key]);
      if (problem) problems[field.key] = problem;
    }
    setError(null);
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    setSaving(true);
    // Blank secrets are left out, so the server keeps the saved ones.
    const sent = Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== '' || !provider.fields.find((f) => f.key === key)?.secret));
    const body = { provider: provider.id, name: name.trim(), values: sent, portals, isDefault, notes: notes.trim(), version: connection?.version };
    try {
      const saved = connection ? await updateConnection(org, connection.id, body) : await createConnection(org, body);
      onSaved(saved);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        setError(err.status === 409 ? 'Someone else changed this connection. Close and open it again.' : err.message);
      } else {
        setError(errorMessage(err));
      }
      setSaving(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(redirectUri);
    setCopied(true);
  }

  return (
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="sm" slotProps={{ paper: { component: 'form', onSubmit: submit } as object }}>
      <DialogTitle component="div" sx={{ display: 'flex', alignItems: 'center', gap: 1.25, pb: 1 }}>
        <ProviderIcon provider={provider} size={32} />
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h2" component="h2">
            {connection ? `Edit ${connection.name}` : `Connect ${provider.name}`}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {provider.summary}
          </Typography>
        </Box>
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 0.5 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {(provider.setup?.length ?? 0) > 0 && (
            <Box sx={{ bgcolor: 'action.hover', borderRadius: 1, px: 1.5, py: 1 }}>
              <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                <Typography variant="subtitle2">Before you start</Typography>
                <Link href={provider.docs} target="_blank" rel="noopener noreferrer" variant="body2" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
                  Developer docs <OpenInNewIcon sx={{ fontSize: 14 }} />
                </Link>
              </Stack>
              <Box component="ol" sx={{ m: 0, pl: 2.5, typography: 'body2', color: 'text.secondary', '& li + li': { mt: 0.25 } }}>
                {provider.setup?.map((step) => <li key={step}>{step}</li>)}
              </Box>
            </Box>
          )}
          {provider.auth === 'oauth' && (
            <TextField
              label="Redirect URI (add it to the provider's app)"
              value={redirectUri}
              slotProps={{
                htmlInput: { readOnly: true },
                input: {
                  endAdornment: (
                    <Tooltip title={copied ? 'Copied' : 'Copy'}>
                      <IconButton size="small" onClick={copy} aria-label="Copy the redirect URI">
                        <ContentCopyIcon fontSize="inherit" />
                      </IconButton>
                    </Tooltip>
                  ),
                },
              }}
              fullWidth
            />
          )}
          <TextField label="Connection name" value={name} onChange={(e) => setName(e.target.value)} required error={!!errors.name} helperText={errors.name ?? 'Shown to people choosing how to send, e.g. "Sales WhatsApp".'} fullWidth />
          {provider.fields.map((field) => (
            <FieldInput
              key={field.key}
              field={field}
              value={values[field.key]}
              saved={!!connection?.secretKeys.includes(field.key)}
              error={errors[field.key]}
              onChange={(value) => setValues((v) => ({ ...v, [field.key]: value }))}
            />
          ))}
          <FormControlLabel
            control={<Switch checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />}
            label={
              <Typography variant="body2">
                Default for {slot?.name ?? 'this slot'}
                <Typography component="span" variant="body2" color="text.secondary">
                  {' '}
                  · the one portals use, unless another is kept for them below; the slot's current default stops being it
                </Typography>
              </Typography>
            }
          />
          <Box>
            <Typography variant="subtitle2">Keep it for some portals</Typography>
            <Typography variant="body2" color="text.secondary">
              {portals.length === 0
                ? 'None ticked: every portal may use it, when it is the default.'
                : `The ${portals.length} ticked send through it instead of the default; the others never do.`}
            </Typography>
            {errors.portals && (
              <Typography variant="body2" color="error">
                {errors.portals}
              </Typography>
            )}
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', mt: 0.5 }}>
              {PORTALS.map((portal) => (
                <FormControlLabel
                  key={portal.id}
                  control={<Checkbox size="small" checked={portals.includes(portal.id)} onChange={() => togglePortal(portal.id)} />}
                  label={<Typography variant="body2">{portal.name}</Typography>}
                  sx={{ m: 0 }}
                />
              ))}
            </Box>
          </Box>
          <TextField
            label="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            multiline
            minRows={2}
            error={!!errors.notes}
            helperText={errors.notes ?? 'For your team: who owns the account, when the key is changed. Never put a key here.'}
            slotProps={{ htmlInput: { maxLength: 1000 } }}
            fullWidth
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="contained" disabled={saving}>
          {saving ? 'Saving…' : connection ? 'Save' : provider.auth === 'oauth' ? 'Save and authorize' : 'Connect'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
