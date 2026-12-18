/** Audience lists: segments by filters, contacts from the CRM and hand-picked lists; making one, and its people. */
import {
  check, formatDate, FormDialog, listQuery, moduleApi, OpenRow, ScrollBox, SectionHeader, StatusChip, useApi, useChoices, useDebounced, usePortal, withQuery, Wizard, type PortalRecord,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormLabel from '@mui/material/FormLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import { useState } from 'react';
import {
  candidatesPath, changeMembers, createRecord, deleteRecord, duplicateAudience, membersPath, num, previewAudience, refreshAudience, str, tzOffset,
  type Counts, type Group, type Members, type Page, type Rule,
} from './api.ts';
import { Empty, Loading, plural, Problem } from './common.tsx';
import { fieldOf, FIELDS, filterCount, groupsProblem, input, LIMITS, OPS, parseGroups } from './filters.ts';
import { audienceNameSchema } from './schemas.ts';

const KINDS: Array<[string, string, string]> = [
  ['segment', 'Contacts matching filters', 'Everyone in your contacts who matches the filters below.'],
  ['crm', 'Contacts from the CRM', 'Only contacts that came from the CRM, narrowed by the filters.'],
  ['list', 'Hand-picked', 'Nobody at first: you add people one by one.'],
];
const MODES: Array<[string, string, string]> = [
  ['live', 'Live', 'Always matches the filters: people join and leave as their details change.'],
  ['fixed', 'Fixed', 'Saves who matches now and never changes.'],
  ['growing', 'Live add-only', 'New matches join, and nobody leaves unless you remove them.'],
];
const modeLabel = (m: unknown) => MODES.find(([k]) => k === m)?.[1] ?? '—';

export function Audiences({ title }: Readonly<{ title: string }>) {
  const [view, setView] = useState<{ kind: 'list' } | { kind: 'new' } | { kind: 'detail'; id: string }>({ kind: 'list' });
  if (view.kind === 'new') return <NewAudience onCancel={() => setView({ kind: 'list' })} onDone={(id) => setView({ kind: 'detail', id })} />;
  if (view.kind === 'detail') return <AudienceDetail id={view.id} onBack={() => setView({ kind: 'list' })} onOpen={(id) => setView({ kind: 'detail', id })} />;
  return <AudienceList title={title} onNew={() => setView({ kind: 'new' })} onOpen={(id) => setView({ kind: 'detail', id })} />;
}

function AudienceList({ title, onNew, onOpen }: Readonly<{ title: string; onNew: () => void; onOpen: (id: string) => void }>) {
  const { org } = usePortal();
  const lists = useApi<Page>(withQuery(moduleApi(org.slug, 'audiences'), listQuery({ pageSize: 100, sort: { field: 'createdAt', dir: 'desc' } })));
  const [removing, setRemoving] = useState<PortalRecord | null>(null);

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Lists of contacts to send campaigns, sequences and app messages to." actions={<Button variant="contained" onClick={onNew}>New list</Button>} />
      {lists.loading && !lists.data && <Loading />}
      {lists.error && !lists.data && <Problem error={lists.error} retry={lists.reload} />}
      {lists.data && lists.data.items.length === 0 && <Empty>No audience lists yet. Create one to get started.</Empty>}
      {lists.data && lists.data.items.length > 0 && (
        <Paper variant="outlined">
          <ScrollBox label="Audience lists">
            <Table size="small" aria-label="Audience lists">
              <TableHead>
                <TableRow><TableCell>List</TableCell><TableCell>Owner</TableCell><TableCell align="right">People</TableCell><TableCell>Updates</TableCell><TableCell>Criteria</TableCell><TableCell>Created</TableCell><TableCell /></TableRow>
              </TableHead>
              <TableBody>
                {lists.data.items.map((l) => {
                  const v = l.values;
                  const n = filterCount(parseGroups(v.rules));
                  return (
                    <OpenRow key={l.id} onOpen={() => onOpen(l.id)}>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{str(v.name)}</Typography>
                        {str(v.description) && <Typography variant="caption" color="text.secondary">{str(v.description)}</Typography>}
                      </TableCell>
                      <TableCell>{str(v.owner) || '—'}</TableCell>
                      <TableCell align="right">{num(v.memberCount) ?? '—'}</TableCell>
                      <TableCell>{modeLabel(v.mode)}</TableCell>
                      <TableCell>{v.kind === 'list' ? 'Hand-picked' : n === 0 ? 'Everyone' : plural(n, 'filter', 'filters')}</TableCell>
                      <TableCell>{formatDate(l.createdAt.slice(0, 10))}</TableCell>
                      <TableCell align="right" onClick={(e) => e.stopPropagation()}><IconButton aria-label={`Delete ${str(v.name)}`} onClick={() => setRemoving(l)}><DeleteOutline fontSize="small" /></IconButton></TableCell>
                    </OpenRow>
                  );
                })}
              </TableBody>
            </Table>
          </ScrollBox>
        </Paper>
      )}
      {removing && (
        <FormDialog
          title="Delete this audience list?"
          description="Campaigns and sequences that use it keep their history; the list stops updating."
          submitLabel="Delete"
          danger
          onClose={() => setRemoving(null)}
          onSubmit={async () => {
            await deleteRecord(org.slug, 'audiences', removing);
            setRemoving(null);
            lists.reload();
          }}
        >
          <Typography variant="body2">{str(removing.values.name)}</Typography>
        </FormDialog>
      )}
    </Stack>
  );
}

const newRule = (): Rule => ({ field: 'city', op: 'contains', value: '' });

const splitValues = (text: string) => text.split(',').map((s) => s.trim()).filter(Boolean);

/** Free values separated by commas; keeps what is being typed (a trailing comma) while the rule holds the parsed list. */
function ListValues({ label, values, onChange }: Readonly<{ label: string; values: string[]; onChange: (values: string[]) => void }>) {
  const [text, setText] = useState(values.join(', '));
  const shownText = splitValues(text).join('\n') === values.join('\n') ? text : values.join(', ');
  return (
    <TextField label={label} value={shownText} onChange={(e) => { setText(e.target.value); onChange(splitValues(e.target.value)); }} helperText="Separate with commas" size="small" />
  );
}

/** One group of filters: field, how, value. */
export function GroupsEditor({ groups, onChange }: Readonly<{ groups: Group[]; onChange: (g: Group[]) => void }>) {
  const total = filterCount(groups);
  const origins = useChoices('contacts', 'origin');
  const optionsOf = (field: ReturnType<typeof fieldOf>) =>
    (field?.key === 'origin' ? origins.options.map((o): [string, string] => [o.value, o.label]) : field?.options);
  const setRule = (g: number, r: number, rule: Rule) => onChange(groups.map((x, i) => (i === g ? { ...x, rules: x.rules.map((y, j) => (j === r ? rule : y)) } : x)));
  return (
    <Stack spacing={1}>
      {groups.length === 0 && <Typography variant="body2" color="text.secondary">No filters: every contact of the kind you picked is in the list.</Typography>}
      {groups.map((group, g) => (
        <Paper key={g} variant="outlined" sx={{ p: 1.5 }}>
          <Stack spacing={1}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>Group {g + 1}</Typography>
              <TextField select label={`Group ${g + 1} matches`} value={group.match} onChange={(e) => onChange(groups.map((x, i) => (i === g ? { ...x, match: e.target.value as Group['match'] } : x)))} size="small" sx={{ minWidth: 170 }}>
                <MenuItem value="all">All of these</MenuItem>
                <MenuItem value="any">Any of these</MenuItem>
              </TextField>
              <Button size="small" color="inherit" onClick={() => onChange(groups.filter((_, i) => i !== g))}>Remove group</Button>
            </Stack>
            {group.rules.map((rule, r) => {
              const field = fieldOf(rule.field);
              const kind = field?.kind ?? 'text';
              const need = input(rule);
              const at = `Group ${g + 1} filter ${r + 1}`;
              return (
                <Stack key={r} direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                  <TextField select label={`${at} field`} value={rule.field} onChange={(e) => setRule(g, r, { field: e.target.value, op: OPS[fieldOf(e.target.value)!.kind][0]![0], value: '', values: [] })} size="small" sx={{ minWidth: 170 }}>
                    {FIELDS.map((f) => <MenuItem key={f.key} value={f.key}>{f.label}</MenuItem>)}
                  </TextField>
                  <TextField select label={`${at} how`} value={rule.op} onChange={(e) => setRule(g, r, { ...rule, op: e.target.value, value: '', values: [] })} size="small" sx={{ minWidth: 170 }}>
                    {OPS[kind].map(([op, l]) => <MenuItem key={op} value={op}>{l}</MenuItem>)}
                  </TextField>
                  {(need === 'value' || need === 'number' || need === 'days') && (
                    <TextField label={`${at} value`} type={need === 'value' ? 'text' : 'number'} value={rule.value ?? ''} onChange={(e) => setRule(g, r, { ...rule, value: e.target.value })} size="small" />
                  )}
                  {need === 'values' && (optionsOf(field) ? (
                    <TextField select label={`${at} values`} value={rule.values ?? []} onChange={(e) => setRule(g, r, { ...rule, values: e.target.value as unknown as string[] })} size="small" sx={{ minWidth: 180 }} slotProps={{ select: { multiple: true } }}>
                      {optionsOf(field)!.map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
                    </TextField>
                  ) : (
                    <ListValues label={`${at} values`} values={rule.values ?? []} onChange={(values) => setRule(g, r, { ...rule, values })} />
                  ))}
                  {need === 'pair' && (
                    <>
                      <TextField label={`${at} from`} type={kind === 'number' ? 'number' : 'date'} value={rule.values?.[0] ?? ''} onChange={(e) => setRule(g, r, { ...rule, values: [e.target.value, rule.values?.[1] ?? ''] })} size="small" slotProps={{ inputLabel: { shrink: true } }} />
                      <TextField label={`${at} to`} type={kind === 'number' ? 'number' : 'date'} value={rule.values?.[1] ?? ''} onChange={(e) => setRule(g, r, { ...rule, values: [rule.values?.[0] ?? '', e.target.value] })} size="small" slotProps={{ inputLabel: { shrink: true } }} />
                    </>
                  )}
                  <IconButton aria-label={`Remove ${at.toLowerCase()}`} onClick={() => onChange(groups.map((x, i) => (i === g ? { ...x, rules: x.rules.filter((_, j) => j !== r) } : x)))}><DeleteOutline fontSize="small" /></IconButton>
                </Stack>
              );
            })}
            <div>
              <Button size="small" disabled={total >= LIMITS.rules} onClick={() => onChange(groups.map((x, i) => (i === g ? { ...x, rules: [...x.rules, newRule()] } : x)))}>Add filter</Button>
            </div>
          </Stack>
        </Paper>
      ))}
      <div><Button size="small" disabled={groups.length >= LIMITS.groups} onClick={() => onChange([...groups, { match: 'all', rules: [newRule()] }])}>Add group</Button></div>
    </Stack>
  );
}

function NewAudience({ onCancel, onDone }: Readonly<{ onCancel: () => void; onDone: (id: string) => void }>) {
  const { org, session } = usePortal();
  const [kind, setKind] = useState('segment');
  const [match, setMatch] = useState<'all' | 'any'>('all');
  const [groups, setGroups] = useState<Group[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [owner, setOwner] = useState(session.user.email);
  const [mode, setMode] = useState('live');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [filterProblem, setFilterProblem] = useState<string | null>(null);
  const [preview, setPreview] = useState<Counts | null>(null);

  const runPreview = async () => {
    setPreview(null);
    const p = groupsProblem(groups);
    setFilterProblem(p);
    if (p) return;
    try {
      setPreview((await previewAudience(org.slug, { kind, rules: groups, match, search: '', tz: tzOffset() })).counts);
    } catch (e) {
      setFilterProblem((e as Error).message);
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title="New audience list" />
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Wizard
          submitLabel="Create list"
          onCancel={onCancel}
          steps={[
            {
              label: 'Choose the audience',
              validate: () => {
                if (kind === 'list') return true;
                const p = groupsProblem(groups);
                setFilterProblem(p);
                return p === null;
              },
              content: (
                <Stack spacing={2}>
                  <RadioGroup value={kind} onChange={(e) => { setKind(e.target.value); setPreview(null); }} aria-label="Who is in it">
                    {KINDS.map(([k, l, hint]) => <FormControlLabel key={k} value={k} control={<Radio />} label={<span>{l} <Typography component="span" variant="caption" color="text.secondary">— {hint}</Typography></span>} />)}
                  </RadioGroup>
                  {kind !== 'list' && (
                    <>
                      {groups.length > 1 && (
                        <TextField select label="Groups combine with" value={match} onChange={(e) => setMatch(e.target.value as 'all' | 'any')} size="small" sx={{ maxWidth: 240 }}>
                          <MenuItem value="all">All groups (and)</MenuItem>
                          <MenuItem value="any">Any group (or)</MenuItem>
                        </TextField>
                      )}
                      <GroupsEditor groups={groups} onChange={(g) => { setGroups(g); setPreview(null); }} />
                      {filterProblem && <Alert severity="warning">{filterProblem}</Alert>}
                      <div><Button size="small" onClick={runPreview}>Preview</Button></div>
                      {preview && <Typography variant="body2">{plural(preview.total, 'person matches', 'people match')} now ({preview.withEmail} with an email, {preview.withPhone} with a phone).</Typography>}
                    </>
                  )}
                </Stack>
              ),
            },
            {
              label: 'Name the list',
              validate: () => {
                const c = check(audienceNameSchema, { name, owner });
                setErrors(c.errors);
                return c.ok;
              },
              content: (
                <Stack spacing={2}>
                  <TextField label="List name" value={name} onChange={(e) => setName(e.target.value)} error={Boolean(errors.name)} helperText={errors.name} size="small" fullWidth />
                  <TextField label="Description" value={description} onChange={(e) => setDescription(e.target.value)} size="small" fullWidth />
                  <TextField label="Owner" value={owner} onChange={(e) => setOwner(e.target.value)} error={Boolean(errors.owner)} helperText={errors.owner} size="small" fullWidth />
                  <FormLabel>How this list updates</FormLabel>
                  <Typography variant="caption" color="text.secondary">You cannot change this later.</Typography>
                  <RadioGroup value={mode} onChange={(e) => setMode(e.target.value)} aria-label="How this list updates">
                    {MODES.map(([k, l, hint]) => <FormControlLabel key={k} value={k} control={<Radio />} label={<span>{l} <Typography component="span" variant="caption" color="text.secondary">— {hint}</Typography></span>} />)}
                  </RadioGroup>
                </Stack>
              ),
            },
          ]}
          onSubmit={async () => {
            const made = await createRecord(org.slug, 'audiences', {
              name: name.trim(), description: description.trim() || null, owner: owner.trim(), kind, mode, match,
              rules: kind === 'list' ? '[]' : JSON.stringify(groups), memberCount: 0,
            });
            await refreshAudience(org.slug, made.id);
            onDone(made.id);
          }}
        />
      </Paper>
    </Stack>
  );
}

function AudienceDetail({ id, onBack, onOpen }: Readonly<{ id: string; onBack: () => void; onOpen: (id: string) => void }>) {
  const { org } = usePortal();
  const [q, setQ] = useState('');
  const search = useDebounced(q, 300);
  const [page, setPage] = useState(1);
  const members = useApi<Members>(membersPath(org.slug, id, search, page));
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<PortalRecord | null>(null);
  const [copying, setCopying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (members.loading && !members.data) return <Loading />;
  if (members.error && !members.data) return <Problem error={members.error} retry={members.reload} />;
  const m = members.data;
  const list = m?.list;
  if (!m || !list) return null;
  const fixed = list.values.mode === 'fixed';
  const pages = Math.max(1, Math.ceil(m.total / m.pageSize));

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={str(list.values.name)}
        description={str(list.values.description)}
        actions={
          <Stack direction="row" spacing={1}>
            <Button onClick={onBack}>Back to lists</Button>
            {!fixed && <Button onClick={() => refreshAudience(org.slug, id).then(members.reload, (e: Error) => setProblem(e.message))}>Refresh</Button>}
            <Button onClick={() => setCopying(true)}>Duplicate</Button>
            {!fixed && <Button variant="contained" onClick={() => setAdding(true)}>Add people</Button>}
          </Stack>
        }
      />
      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
        <StatusChip label={`${plural(m.counts?.total ?? m.total, 'person', 'people')} right now`} tone="info" />
        <StatusChip label={modeLabel(list.values.mode)} />
        {fixed && str(list.values.syncedAt) && <StatusChip label={`Fixed on ${formatDate(str(list.values.syncedAt).slice(0, 10))}`} />}
        {m.counts && <StatusChip label={`${m.counts.withEmail} with email · ${m.counts.optedOut} opted out`} />}
      </Stack>
      {problem && <Alert severity="error" onClose={() => setProblem(null)}>{problem}</Alert>}
      <TextField label="Search people" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} size="small" />
      {m.items.length === 0 ? <Empty>{q ? 'No one matches that search.' : 'Nobody is in this list yet.'}</Empty> : (
        <Paper variant="outlined">
          <ScrollBox label="People">
            <Table size="small" aria-label="People">
              <TableHead><TableRow><TableCell>Name</TableCell><TableCell>Email</TableCell><TableCell>Phone</TableCell><TableCell>City</TableCell><TableCell>Stage</TableCell><TableCell /></TableRow></TableHead>
              <TableBody>
                {m.items.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>{str(c.values.name)}{c.mark === 'manual' ? ' (added)' : ''}</TableCell>
                    <TableCell>{str(c.values.email) || '—'}</TableCell>
                    <TableCell>{str(c.values.phone) || '—'}</TableCell>
                    <TableCell>{str(c.values.city) || '—'}</TableCell>
                    <TableCell>{str(c.values.stage) || '—'}</TableCell>
                    <TableCell align="right">{!fixed && <Button size="small" color="inherit" onClick={() => setRemoving(c)}>Remove</Button>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        </Paper>
      )}
      {pages > 1 && (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <Typography variant="body2">Page {page} of {pages}</Typography>
          <Button disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
        </Stack>
      )}
      {adding && <AddPeople id={id} onClose={() => setAdding(false)} onDone={() => { setAdding(false); members.reload(); }} />}
      {removing && (
        <FormDialog
          title="Remove this person from the list?"
          description="They stay in your contacts, and the list does not take them back on its own."
          submitLabel="Remove"
          danger
          onClose={() => setRemoving(null)}
          onSubmit={async () => {
            await changeMembers(org.slug, id, { remove: [removing.id] });
            setRemoving(null);
            members.reload();
          }}
        >
          <Typography variant="body2">{str(removing.values.name)}</Typography>
        </FormDialog>
      )}
      {copying && <DuplicateDialog list={list} onClose={() => setCopying(false)} onDone={(newId) => { setCopying(false); onOpen(newId); }} />}
    </Stack>
  );
}

function AddPeople({ id, onClose, onDone }: Readonly<{ id: string; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [q, setQ] = useState('');
  const search = useDebounced(q, 300);
  const cands = useApi<Members>(candidatesPath(org.slug, id, search));
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <FormDialog
      title="Add people"
      submitLabel={picked.length ? `Add ${picked.length}` : 'Add'}
      onClose={onClose}
      onSubmit={async () => {
        if (picked.length === 0) throw new Error('Select at least one person to add');
        await changeMembers(org.slug, id, { add: picked });
        onDone();
      }}
    >
      <TextField label="Search contacts" value={q} onChange={(e) => setQ(e.target.value)} size="small" fullWidth />
      {cands.loading && !cands.data && <Loading />}
      {cands.data && cands.data.items.length === 0 && <Empty>{q ? 'No one matches that search.' : 'Everyone eligible is already in this list.'}</Empty>}
      {cands.data?.items.map((c) => (
        <FormControlLabel
          key={c.id}
          control={<Checkbox checked={picked.includes(c.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id))} />}
          label={`${str(c.values.name)}${str(c.values.email) ? ` · ${str(c.values.email)}` : ''}`}
        />
      ))}
    </FormDialog>
  );
}

function DuplicateDialog({ list, onClose, onDone }: Readonly<{ list: PortalRecord; onClose: () => void; onDone: (id: string) => void }>) {
  const { org } = usePortal();
  const [name, setName] = useState(`${str(list.values.name)} (fixed)`);
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Duplicate as a fixed list"
      description="The copy keeps the people in this list now and never changes."
      submitLabel="Duplicate"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const c = check(audienceNameSchema.pick({ name: true }), { name });
        if (!c.ok) return { fields: c.errors };
        const r = await duplicateAudience(org.slug, list.id, c.value.name);
        onDone(r.list.id);
      }}
    >
      <TextField label="Name of the copy" value={name} onChange={(e) => setName(e.target.value)} error={Boolean(errors.name)} helperText={errors.name} size="small" fullWidth />
    </FormDialog>
  );
}
