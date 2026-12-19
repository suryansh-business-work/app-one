/**
 * Feature flags: groups with the flags inside them, an on/off switch on each, the editor (key, targeting, rollout),
 * a look-up by words, group or state, export and import as a JSON file (with a preview of what would change), and a
 * check of what one person gets. A protected flag is changed and deleted by owners and admins only.
 */
import { Card, check, FormDialog, ScrollBox, SectionHeader, StatusChip, useApi, useConfirm, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import {
  createFlag, deleteFlag, evaluateFlags, exportFlags, flagsPath, importFlags, list, num, previewImport, str, toggleFlag, updateFlag,
  type Decision, type FlagRow, type PlanRow,
} from './api.ts';
import { Empty, Loading, message, Problem, Rows as PlainTable, Status } from './common.tsx';
import { ENVIRONMENT_LABELS, ENVIRONMENTS, evaluateSchema, flagSchema, type FlagDraft } from './schemas.ts';

type Rows = { items: FlagRow[] };

/** Groups first, each followed by the flags inside it; then flags in no group. */
export function ordered(items: FlagRow[]): Array<{ flag: FlagRow; depth: number }> {
  const byKey = (a: FlagRow, b: FlagRow) => str(a.values.key).localeCompare(str(b.values.key));
  const top = items.filter((f) => !str(f.values.group)).sort(byKey);
  const out: Array<{ flag: FlagRow; depth: number }> = [];
  for (const f of top) {
    out.push({ flag: f, depth: 0 });
    for (const c of items.filter((x) => str(x.values.group) === f.id).sort(byKey)) out.push({ flag: c, depth: 1 });
  }
  // Flags whose group is gone still show, at the end.
  for (const f of items) if (!out.some((o) => o.flag.id === f.id)) out.push({ flag: f, depth: 1 });
  return out;
}

/** The flags to show: the words in the key, name, owner or description, and the state. A group stays with its flags. */
export function found(items: FlagRow[], words: string, state: string): FlagRow[] {
  const q = words.trim().toLowerCase();
  const fits = (f: FlagRow) => ['key', 'name', 'owner', 'description'].some((k) => str(f.values[k]).toLowerCase().includes(q)) && (!state || f.effective === (state === 'live'));
  const keep = new Set(items.filter(fits).flatMap((f) => [f.id, str(f.values.group)]));
  return items.filter((f) => keep.has(f.id));
}

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function FeatureFlags({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const flags = useApi<Rows>(flagsPath(org.slug));
  const confirm = useConfirm();
  const [editing, setEditing] = useState<FlagRow | 'new' | null>(null);
  const [plan, setPlan] = useState<{ file: unknown; rows: PlanRow[] } | null>(null);
  const [words, setWords] = useState('');
  const [state, setState] = useState('');
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  if (flags.loading && !flags.data) return <Loading />;
  if (flags.error && !flags.data) return <Problem error={flags.error} retry={flags.reload} />;
  const items = flags.data!.items;
  const shown = found(items, words, state);

  const toggle = async (f: FlagRow, enabled: boolean) => {
    try {
      await toggleFlag(org.slug, f.id, enabled, f.version);
    } catch (e) {
      setNotice({ tone: 'error', text: message(e) });
    }
    flags.reload();
  };
  const remove = async (f: FlagRow) => {
    const sure = await confirm({ title: `Delete ${str(f.values.key)}?`, message: 'Apps that ask for it get "off".', confirmLabel: 'Delete', destructive: true });
    if (!sure) return;
    try {
      await deleteFlag(org.slug, f.id);
      setNotice({ tone: 'success', text: `Deleted ${str(f.values.key)}.` });
    } catch (e) {
      setNotice({ tone: 'error', text: message(e) });
    }
    flags.reload();
  };
  const runExport = async () => {
    try {
      download(`feature-flags-${org.slug}.json`, await exportFlags(org.slug));
    } catch (e) {
      setNotice({ tone: 'error', text: message(e) });
    }
  };
  const runImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      setPlan({ file: parsed, rows: (await previewImport(org.slug, parsed)).plan });
    } catch (e) {
      setNotice({ tone: 'error', text: e instanceof SyntaxError ? 'That file is not JSON.' : message(e) });
    }
  };
  const importNow = async (file: unknown) => {
    const r = await importFlags(org.slug, file);
    const skipped = r.skipped.length ? ` Not grouped: ${r.skipped.join(' ')}` : '';
    setPlan(null);
    setNotice({ tone: 'success', text: `Imported: ${r.created} new, ${r.updated} updated.${skipped}` });
    flags.reload();
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="A group switches every flag inside it off when it is off. Targeted people get a flag before the rollout share is counted."
        actions={
          <Stack direction="row" spacing={1}>
            <Button color="inherit" onClick={() => void runExport()}>Export</Button>
            <Button component="label" color="inherit">
              Import
              <input hidden type="file" accept="application/json,.json" aria-label="Import file" onChange={(e) => { void runImport(e.target.files?.[0]); e.target.value = ''; }} />
            </Button>
            <Button variant="contained" color="inherit" onClick={() => setEditing('new')}>New flag</Button>
          </Stack>
        }
      />
      {notice && <Alert severity={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      <Card title="Flags">
        {items.length > 0 && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 2 }}>
            <TextField label="Search flags" type="search" value={words} onChange={(e) => setWords(e.target.value)} sx={{ minWidth: { sm: 260 } }} />
            <TextField select label="State" value={state} onChange={(e) => setState(e.target.value)} sx={{ minWidth: 160 }}>
              <MenuItem value="">Any</MenuItem>
              <MenuItem value="live">Live</MenuItem>
              <MenuItem value="off">Off</MenuItem>
            </TextField>
          </Stack>
        )}
        {shown.length === 0 ? <Empty>{items.length === 0 ? 'No feature flags yet.' : 'No flag fits.'}</Empty> : (
          <ScrollBox label="Feature flags">
            <Table size="small" aria-label="Feature flags">
              <TableHead>
                <TableRow>
                  <TableCell>Key</TableCell>
                  <TableCell>Name</TableCell>
                  <TableCell>Rollout</TableCell>
                  <TableCell>Environments</TableCell>
                  <TableCell>State</TableCell>
                  <TableCell align="right">On</TableCell>
                  <TableCell align="right">Change</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {ordered(shown).map(({ flag: f, depth }) => (
                  <TableRow key={f.id}>
                    <TableCell sx={{ pl: depth ? 4 : 2, fontFamily: 'monospace' }}>{str(f.values.key)}</TableCell>
                    <TableCell>
                      {str(f.values.name)}
                      {f.children > 0 && <Typography variant="caption" color="text.secondary" component="div">Group of {f.children}</Typography>}
                    </TableCell>
                    <TableCell>{num(f.values.rolloutPercent) ?? 100}%</TableCell>
                    <TableCell>{list(f.values.environments).map((e) => ENVIRONMENT_LABELS[e] ?? e).join(', ') || 'All'}</TableCell>
                    <TableCell>
                      {f.effective ? <StatusChip label="Live" tone="good" /> : <StatusChip label={f.values.enabled === true ? 'Group off' : 'Off'} tone="neutral" />}
                      {f.values.protected === true && <> <StatusChip label="Protected" tone="info" /></>}
                    </TableCell>
                    <TableCell align="right">
                      <Switch checked={f.values.enabled === true} onChange={(_, v) => void toggle(f, v)} slotProps={{ input: { 'aria-label': `Switch ${str(f.values.key)}` } }} />
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      <Button size="small" color="inherit" onClick={() => setEditing(f)}>Edit</Button>
                      <Button size="small" color="error" onClick={() => void remove(f)}>Delete</Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      <Evaluate />
      {plan && (
        <FormDialog title="Import these flags?" submitLabel="Import" maxWidth="md" onClose={() => setPlan(null)} onSubmit={() => importNow(plan.file)} disabled={plan.rows.every((r) => r.does === 'nothing')}>
          <PlainTable
            label="What the file changes" head={['Key', 'Name', 'What happens', 'Changes']} empty="The file has no flags."
            rows={plan.rows.map((r) => ({ key: r.key, cells: [r.key, r.name, <Status key="s" value={r.does} />, r.changes.map((c) => CHANGES[c]).join(', ') || '—'] }))}
          />
        </FormDialog>
      )}
      {editing && (
        <FlagDialog
          flag={editing === 'new' ? null : editing}
          groups={items.filter((f) => !str(f.values.group) && (editing === 'new' || f.id !== editing.id))}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            flags.reload();
          }}
        />
      )}
    </Stack>
  );
}

const CHANGES: Record<string, string> = { name: 'Name', description: 'Description', enabled: 'On or off', rolloutPercent: 'Rollout', group: 'Group' };

function draftOf(f: FlagRow | null): FlagDraft {
  const v = f?.values ?? {};
  return {
    key: str(v.key),
    name: str(v.name),
    description: str(v.description),
    enabled: v.enabled === true,
    group: str(v.group) || null,
    rolloutPercent: num(v.rolloutPercent) ?? 100,
    environments: list(v.environments) as FlagDraft['environments'],
    includeEmails: str(v.includeEmails),
    includeDomains: list(v.includeDomains),
    excludeEmails: str(v.excludeEmails),
    owner: str(v.owner),
    removeBy: str(v.removeBy),
    protected: v.protected === true,
  };
}

export function FlagDialog({ flag, groups, onClose, onDone }: Readonly<{ flag: FlagRow | null; groups: FlagRow[]; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<FlagDraft>(() => draftOf(flag));
  const [domains, setDomains] = useState(() => draftOf(flag).includeDomains.join(', '));
  const [errors, setErrors] = useState<Record<string, string>>({});
  // A bad domain is reported at its place in the list ("includeDomains.1"); the server may name the whole field.
  const domainError = errors.includeDomains ?? Object.entries(errors).find(([k]) => k.startsWith('includeDomains.'))?.[1];
  const set = <K extends keyof FlagDraft>(key: K, value: FlagDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const text = (key: 'key' | 'name' | 'description' | 'includeEmails' | 'excludeEmails' | 'owner', label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={(e) => set(key, e.target.value)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );

  return (
    <FormDialog
      title={flag ? `Edit ${str(flag.values.key)}` : 'New feature flag'}
      submitLabel={flag ? 'Save' : 'Create'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const input = { ...draft, includeDomains: domains.split(/[\s,]+/).filter(Boolean) };
        const checked = check(flagSchema, input);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const body = { ...checked.value, removeBy: checked.value.removeBy };
        if (flag) await updateFlag(org.slug, flag.id, flag.version, { ...body, key: undefined });
        else await createFlag(org.slug, body);
        onDone();
      }}
    >
      {text('key', 'Key', { disabled: Boolean(flag), helperText: errors.key ?? (flag ? 'A flag’s key cannot change.' : 'What the code checks, such as new-checkout.') })}
      {text('name', 'Name')}
      {text('description', 'Description', { multiline: true, minRows: 2 })}
      <FormControlLabel control={<Switch checked={draft.enabled} onChange={(_, v) => set('enabled', v)} />} label="On" />
      <TextField select label="Group" value={draft.group ?? ''} onChange={(e) => set('group', e.target.value || null)} error={Boolean(errors.group)} helperText={errors.group} size="small" fullWidth>
        <MenuItem value="">No group</MenuItem>
        {groups.map((g) => <MenuItem key={g.id} value={g.id}>{str(g.values.name)} ({str(g.values.key)})</MenuItem>)}
      </TextField>
      <TextField
        label="Rollout %"
        type="number"
        value={Number.isNaN(draft.rolloutPercent) ? '' : draft.rolloutPercent}
        onChange={(e) => set('rolloutPercent', e.target.value === '' ? Number.NaN : Number(e.target.value))}
        error={Boolean(errors.rolloutPercent)}
        helperText={errors.rolloutPercent ?? 'The share of signed-in people who get it.'}
        size="small"
        fullWidth
      />
      <TextField
        select
        label="Environments"
        value={draft.environments}
        // A multiple select always answers with the list of values.
        onChange={(e) => set('environments', e.target.value as unknown as FlagDraft['environments'])}
        slotProps={{ select: { multiple: true } }}
        helperText="Leave empty for every environment."
        size="small"
        fullWidth
      >
        {ENVIRONMENTS.map((e) => <MenuItem key={e} value={e}>{ENVIRONMENT_LABELS[e]}</MenuItem>)}
      </TextField>
      {text('includeEmails', 'Always on for', { multiline: true, minRows: 2, helperText: errors.includeEmails ?? 'One email per line.' })}
      <TextField label="Always on for domains" value={domains} onChange={(e) => setDomains(e.target.value)} error={Boolean(domainError)} helperText={domainError ?? 'Such as example.com, separated by commas.'} size="small" fullWidth />
      {text('excludeEmails', 'Always off for', { multiline: true, minRows: 2, helperText: errors.excludeEmails ?? 'Wins over everything else.' })}
      {text('owner', 'Owner')}
      <TextField label="Remove by" type="date" value={draft.removeBy} onChange={(e) => set('removeBy', e.target.value)} error={Boolean(errors.removeBy)} helperText={errors.removeBy} size="small" fullWidth slotProps={{ inputLabel: { shrink: true } }} />
      <FormControlLabel control={<Switch checked={draft.protected} onChange={(_, v) => set('protected', v)} />} label="Protected: only owners and admins change or delete it" />
    </FormDialog>
  );
}

/** What one person gets, flag by flag, and why. */
function Evaluate() {
  const { org } = usePortal();
  const [email, setEmail] = useState('');
  const [environment, setEnvironment] = useState('');
  const [error, setError] = useState('');
  const [decisions, setDecisions] = useState<Decision[] | null>(null);
  const run = async () => {
    const checked = check(evaluateSchema, { email, environment });
    if (!checked.ok) {
      setError(checked.errors.email);
      return;
    }
    setError('');
    try {
      setDecisions((await evaluateFlags(org.slug, checked.value)).decisions);
    } catch (e) {
      setError(message(e));
    }
  };
  return (
    <Card title="Check a person">
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 1 }}>
        <TextField label="Email" value={email} onChange={(e) => setEmail(e.target.value)} error={Boolean(error)} helperText={error} size="small" />
        <TextField select label="Environment" value={environment} onChange={(e) => setEnvironment(e.target.value)} size="small" sx={{ minWidth: 180 }}>
          <MenuItem value="">Any</MenuItem>
          {ENVIRONMENTS.map((e) => <MenuItem key={e} value={e}>{ENVIRONMENT_LABELS[e]}</MenuItem>)}
        </TextField>
        <Button variant="outlined" color="inherit" onClick={() => void run()}>Check</Button>
      </Stack>
      {decisions && (decisions.length === 0 ? <Empty>No flags to check.</Empty> : (
        <ScrollBox label="Decisions">
          <Table size="small" aria-label="Decisions">
            <TableBody>
              {decisions.map((d) => (
                <TableRow key={d.key}>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{d.key}</TableCell>
                  <TableCell>{d.on ? <StatusChip label="On" tone="good" /> : <StatusChip label="Off" />}</TableCell>
                  <TableCell>{d.reason}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollBox>
      ))}
    </Card>
  );
}
