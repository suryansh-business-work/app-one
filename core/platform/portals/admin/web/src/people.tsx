/** Words and small pieces the people pages share: roles, statuses, what moved, and the inputs of their dialogs. */
import { StatusChip, usePortal, type Module, type Tone } from '@dashapp/platform-ui';
import Autocomplete from '@mui/material/Autocomplete';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo } from 'react';
import type { Move, Person, PersonStatus } from './api.ts';
import { text } from './common.tsx';

export const nameOf = (p: Pick<Person, 'name' | 'email'>) => p.name || p.email;

export const ROLE: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' };
export const roleLabel = (role: string) => ROLE[role] ?? role;
/** Nothing for someone who never had a role. */
export function RoleChip({ role }: Readonly<{ role: string }>) {
  return role && <StatusChip label={roleLabel(role)} tone={role === 'member' ? 'neutral' : 'info'} />;
}

type Look = { label: string; tone: Tone };
export const STATUS: Record<PersonStatus, Look> = {
  active: { label: 'Active', tone: 'good' },
  invited: { label: 'Invited', tone: 'info' },
  suspended: { label: 'Suspended', tone: 'bad' },
  left: { label: 'Left', tone: 'neutral' },
};
export function PersonChip({ status }: Readonly<{ status: PersonStatus }>) {
  return <StatusChip {...STATUS[status]} />;
}

export const ACTION: Record<string, string> = {
  profile: 'Details', roles: 'Custom roles', invite: 'Invite', access: 'Access', remove: 'Remove', suspend: 'Suspend', restore: 'Restore',
};
/** How far a change of access is, for the changes and the history alike. */
const STEP: Record<string, Look> = {
  waiting: { label: 'Waiting', tone: 'warn' },
  asked: { label: 'Asked', tone: 'warn' },
  saved: { label: 'Saved', tone: 'good' },
  done: { label: 'Done', tone: 'good' },
  refused: { label: 'Refused', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};
export function StepChip({ step }: Readonly<{ step: string }>) {
  return <StatusChip {...(STEP[step] ?? { label: step, tone: 'neutral' })} />;
}

/** What is missing or wrong in someone's details. */
const ISSUES: Record<string, string> = {
  'no-name': 'No name', 'no-phone': 'No phone', 'bad-phone': 'Phone looks wrong', 'same-phone': 'Same phone as someone else', 'no-portal': 'Opens no portal',
};
export const issueText = (issues: readonly string[] = []) => issues.map((i) => ISSUES[i] ?? i).join(', ');

/** The organization's own definition of a module. */
export function useModule(id: string): Module {
  const { definition } = usePortal();
  return definition.modules.find((m) => m.id === id)!;
}

/** Portal ids as the names people know. */
export function usePortalNames(): (ids: readonly string[]) => string {
  const { session } = usePortal();
  const names = useMemo(() => new Map(session.apps.map((a) => [a.id, a.name])), [session.apps]);
  return useCallback((ids) => ids.map((id) => names.get(id) ?? id).join(', '), [names]);
}

/** What someone with this role and these portals opens, in words. */
export function useOpens(): (role: string, portals: readonly string[]) => string {
  const names = usePortalNames();
  return useCallback((role, portals) => (role === 'owner' || role === 'admin' ? 'Every portal' : names(portals) || 'No portal'), [names]);
}

const OWN: Record<string, string> = { role: 'Role', portals: 'Portals' };

/** "Phone: 98 → 99", one line per value that moved; a private one only says that it changed. */
export function Moves({ moves }: Readonly<{ moves: readonly Move[] }>) {
  const { fields } = useModule('member-profiles');
  const names = usePortalNames();
  const label = (key: string) => OWN[key] ?? fields.find((f) => f.key === key)?.label ?? key;
  const shown = (field: string, value: string | null | undefined) => {
    if (!value) return 'empty';
    if (field === 'portals') return names(value.split(', '));
    return field === 'role' ? roleLabel(value) : value;
  };
  return (
    <Stack>
      {moves.map((m) => (
        <Typography key={m.field} variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          {m.private ? `${label(m.field)} changed (private)` : `${label(m.field)}: ${shown(m.field, m.before)} → ${shown(m.field, m.after)}`}
        </Typography>
      ))}
    </Stack>
  );
}

export type Choice = { value: string; label: string };

/** Several choices from a list, as chips. */
export function Choices({ label, options, value, onChange, error, help }: Readonly<{
  label: string; options: readonly Choice[]; value: string[]; onChange: (value: string[]) => void; error?: string; help: string;
}>) {
  const name = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  return (
    <Autocomplete
      multiple
      disableCloseOnSelect
      filterSelectedOptions
      size="small"
      options={options.map((o) => o.value)}
      value={value}
      getOptionLabel={name}
      onChange={(_, next) => onChange(next)}
      renderValue={(selected, itemProps) => selected.map((v, index) => <Chip size="small" label={name(v)} {...itemProps({ index })} key={v} />)}
      renderInput={(params) => <TextField {...params} label={label} error={Boolean(error)} helperText={error ?? help} />}
    />
  );
}

/** Why: every change of access needs it, and the history keeps it. */
export function Reason({ value, onChange, error, label = 'Reason', help = 'Kept in the history.' }: Readonly<{
  value: string; onChange: (value: string) => void; error?: string; label?: string; help?: string;
}>) {
  return <TextField label={label} value={value} onChange={text(onChange)} error={Boolean(error)} helperText={error ?? help} size="small" fullWidth multiline minRows={2} />;
}
