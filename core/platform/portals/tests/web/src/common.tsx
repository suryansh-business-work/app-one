/** Pieces every page of Tests shares: the address, the project in view, chips, small tables and the "Raise a bug" form. */
import {
  ApiError, Empty, errorMessage, fileUrl, FormDialog, listQuery, Loading, moduleApi, notifyError, notifySuccess, Problem, request, ScrollBox, sectionPath, StaffPicker, StatusChip, useApi, useChoices, usePortal, withQuery, type FileValue, type PortalRecord, type RecordPage, type Tone,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useCallback, useState, type ReactNode } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { textOf, type BugLink } from './api.ts';

export type Option = { value: string; label: string };

/** The page's own part of the address (`?run=…&project=…`), so what is open can be shared. `set` changes several at once. */
export function useUrl(): { get: (key: string) => string; set: (next: Record<string, string>) => void } {
  const [params, setParams] = useSearchParams();
  const set = useCallback((next: Record<string, string>) => {
    setParams((current) => {
      const copy = new URLSearchParams(current);
      for (const [key, value] of Object.entries(next)) {
        if (value === '') copy.delete(key);
        else copy.set(key, value);
      }
      return copy;
    });
  }, [setParams]);
  return { get: (key) => params.get(key) ?? '', set };
}

/** Runs an action of a button: shows that it works, says what happened, and puts an error on screen. */
export function useAct(): { busy: boolean; act: (run: () => Promise<unknown>, done: string) => Promise<void> } {
  const [busy, setBusy] = useState(false);
  const act = async (run: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await run();
      notifySuccess(done);
    } catch (error) {
      notifyError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return { busy, act };
}

const TONES: Record<string, Tone> = {
  passed: 'good', failed: 'bad', blocked: 'warn', skipped: 'neutral', untested: 'neutral', 'in-progress': 'info', 'no-results': 'neutral',
  high: 'good', medium: 'warn', low: 'bad', unknown: 'neutral',
  active: 'good', revoked: 'bad', expired: 'neutral',
  open: 'info', finished: 'good', fixed: 'good', closed: 'neutral', 'not-a-bug': 'neutral',
};
const LABELS: Record<string, string> = { 'in-progress': 'In progress', 'no-results': 'No results', 'not-a-bug': 'Not a bug', untested: 'Not run yet' };

/** A status as a coloured chip. */
export function Chip({ value }: Readonly<{ value: string }>) {
  return <StatusChip label={LABELS[value] ?? value.charAt(0).toUpperCase() + value.slice(1)} tone={TONES[value] ?? 'neutral'} />;
}

const SEVERITY: Record<string, Tone> = { critical: 'bad', high: 'warn', medium: 'info' };
/** How bad a bug, or how important a case, is. */
export function Severity({ value, label }: Readonly<{ value: string; label: string }>) {
  return value ? <StatusChip label={label} tone={SEVERITY[value] ?? 'neutral'} /> : null;
}

/** A select; `all` adds a first choice that stands for no choice. */
export function SelectField({ label, value, onChange, options, all, error, disabled, width }: Readonly<{
  label: string; value: string; onChange: (value: string) => void; options: readonly Option[]; all?: string; error?: string; disabled?: boolean; width?: number;
}>) {
  return (
    <TextField
      select label={label} value={value} onChange={(e) => onChange(e.target.value)} size="small" fullWidth={!width} sx={width ? { width } : undefined}
      error={Boolean(error)} helperText={error} disabled={disabled}
    >
      {all !== undefined && <MenuItem value="">{all}</MenuItem>}
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}

/** Where a page of this portal is. */
export function useLink(): (section: string, query?: Record<string, string>) => string {
  const { org } = usePortal();
  return (section, query = {}) => withQuery(sectionPath(org.slug, section), new URLSearchParams(query).toString());
}

/** A link to a page of this portal. One inside a sentence (`inText`) is underlined, so colour is not all that marks it. */
export function To({ href, inText = false, children }: Readonly<{ href: string; inText?: boolean; children: ReactNode }>) {
  return <Link component={RouterLink} to={href} underline={inText ? 'always' : 'hover'}>{children}</Link>;
}

/** The organization's projects, for pickers. */
export function useProjects() {
  const { org } = usePortal();
  return useApi<RecordPage>(withQuery(moduleApi(org.slug, 'projects'), listQuery({ sort: { field: 'name', dir: 'asc' }, page: 1, pageSize: 100 })));
}

export const projectOptions = (projects: readonly PortalRecord[]): Option[] => projects.map((p) => ({ value: p.id, label: textOf(p, 'name') }));

/** The project filter of a list: `?project=`, or all of them. */
export function ProjectFilter() {
  const url = useUrl();
  const { data } = useProjects();
  const options = projectOptions(data?.items ?? []);
  // Until the list is here, the select has no name for the project of the address.
  const value = options.some((o) => o.value === url.get('project')) ? url.get('project') : '';
  return <SelectField label="Project" width={220} all="All projects" options={options} value={value} onChange={(project) => url.set({ project })} />;
}

/** Pages about one project: the one in `?project=`, else the first. `children` gets it and the select that changes it. */
export function WithProject({ children }: Readonly<{ children: (project: PortalRecord, picker: ReactNode) => ReactNode }>) {
  const url = useUrl();
  const link = useLink();
  const { data, error, reload } = useProjects();
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  const project = data.items.find((p) => p.id === url.get('project')) ?? data.items[0];
  if (!project) return <Empty>Add the first project under <To inText href={link('projects')}>Projects</To>: everything else belongs to one.</Empty>;
  return children(project, <SelectField label="Project" width={220} options={projectOptions(data.items)} value={project.id} onChange={(id) => url.set({ project: id })} />);
}

/** A plain table of a few rows. */
export function Rows({ label, heads, children }: Readonly<{ label: string; heads: readonly string[]; children: ReactNode }>) {
  return (
    <TableContainer>
      <ScrollBox label={label}>
        <Table size="small" aria-label={label}>
          <TableHead><TableRow>{heads.map((head) => <TableCell key={head}>{head}</TableCell>)}</TableRow></TableHead>
          <TableBody>{children}</TableBody>
        </Table>
      </ScrollBox>
    </TableContainer>
  );
}

/** A bug that a failure or a case has, by title and status; it opens the Bugs page. */
export function BugChip({ bug }: Readonly<{ bug: BugLink }>) {
  const link = useLink();
  return (
    <Stack direction="row" spacing={0.75} component="span" sx={{ alignItems: 'center', display: 'inline-flex' }}>
      <To href={link('bugs')}>{bug.title}</To>
      <Chip value={bug.status} />
    </Stack>
  );
}

/** "Raise a bug" for a failed test or case. `extra` is what else the address needs (the test's key). */
export function BugDialog({ path, title, extra, onDone, onClose }: Readonly<{
  path: string; title: string; extra?: Record<string, string>; onDone: () => void; onClose: () => void;
}>) {
  const severities = useChoices('bugs', 'severity');
  const [form, setForm] = useState({ title, severity: severities.initial('medium'), assignee: '', description: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (next: Partial<typeof form>) => setForm((current) => ({ ...current, ...next }));
  return (
    <FormDialog
      title="Raise a bug" submitLabel="Raise bug" onFieldErrors={setErrors} onClose={onClose}
      description="The failure, the branch and the version are added by themselves."
      onSubmit={async () => {
        const { created } = await request<{ created: boolean }>(path, { method: 'POST', body: { ...extra, ...form } });
        notifySuccess(created ? 'Bug raised.' : 'This failure already has an open bug.');
        onDone();
        onClose();
      }}
    >
      <TextField size="small" label="Title" value={form.title} onChange={(e) => set({ title: e.target.value })} error={Boolean(errors.title)} helperText={errors.title} />
      <SelectField label="Severity" options={severities.offered()} value={form.severity} onChange={(severity) => set({ severity })} error={errors.severity} />
      <StaffPicker label="Assignee (optional)" value={form.assignee || null} onChange={(m) => set({ assignee: m?.email ?? '' })} error={Boolean(errors.assignee)} helperText={errors.assignee} />
      <TextField size="small" label="What happens (optional)" multiline minRows={3} value={form.description} onChange={(e) => set({ description: e.target.value })} />
    </FormDialog>
  );
}

/** The files a record's field holds. */
export const filesOf = (value: unknown): FileValue[] => (Array.isArray(value) ? value as FileValue[] : []);

/** Files by name: each opens in a new tab. */
export function Files({ files }: Readonly<{ files: readonly FileValue[] }>) {
  const { org } = usePortal();
  return (
    <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
      {files.map((f) => <Link key={f.id} href={fileUrl(org.slug, f.id)} target="_blank" rel="noreferrer" variant="body2">{f.name}</Link>)}
    </Stack>
  );
}

/** Text as it was written, with its lines. */
export function Plain({ children }: Readonly<{ children: string }>) {
  return <Box sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 14 }}>{children}</Box>;
}

/** Whether an answer says someone else saved first. */
export const isConflict = (error: unknown): boolean => error instanceof ApiError && error.status === 409;
