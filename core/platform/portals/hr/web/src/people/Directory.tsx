/** The employee directory: search, filters and sorting kept in the address, 50 people a page. */
import { OpenRow, ScrollBox, SectionHeader, StatusChip, formatDate, useApi, useChoices, useDebounced, withQuery } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TableSortLabel from '@mui/material/TableSortLabel';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useSearchParams } from 'react-router-dom';
import { hrApi, type Directory as Answer } from '../api.ts';
import { asChoices, Choice, Loaded, Pager } from '../common.tsx';
import { STATUS, STATUS_TONE, label, picks } from '../labels.ts';
import { photoUrl } from './photo.ts';

/** The columns, with what the server sorts by (the manager's name it does not). */
const COLUMNS: Array<[string, string | null]> = [
  ['Employee', 'name'], ['Job title', 'jobTitle'], ['Department', 'department'], ['Team', null], ['Reports to', null], ['Type', 'employmentType'], ['Joined', 'joinDate'], ['Status', 'status'],
];
const FILTERS = ['q', 'status', 'department', 'team', 'type'];
const KEYS = [...FILTERS, 'sort', 'dir', 'page'];

export function Directory({ title, org, onOpen, onHire }: Readonly<{ title: string; org: string; onOpen: (id: string) => void; onHire: () => void }>) {
  const [params, setParams] = useSearchParams();
  const at = (key: string) => params.get(key) ?? '';
  /** Changes what the list shows; anything but the page starts again from page 1. */
  const show = (patch: Record<string, string>) => setParams((current) => {
    const next = new URLSearchParams(current);
    for (const [key, value] of Object.entries({ page: '', ...patch })) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    return next;
  }, { replace: true });

  const employment = useChoices('employees', 'employmentType');
  const query = new URLSearchParams(KEYS.filter((k) => at(k)).map((k) => [k, at(k)])).toString();
  const state = useApi<Answer>(withQuery(hrApi(org, 'employees'), useDebounced(query, 250)));
  const sort = at('sort') || 'name';
  const dir = at('dir') === 'desc' ? 'desc' : 'asc';
  const filtered = FILTERS.some((k) => at(k));
  /** What the server offers for a filter, with the one that is set. */
  const offered = (key: 'department' | 'team') => asChoices([...new Set([...(state.data?.[`${key}s`] ?? []), at(key)].filter(Boolean))]);

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Everyone on the payroll: their job, pay, reporting line and history."
        actions={<Button variant="contained" color="inherit" startIcon={<Add />} onClick={onHire}>Add employee</Button>} />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: '2fr 1fr 1fr 1fr 1fr' }, gap: 1 }}>
        <TextField size="small" label="Search by name, code, email, title or department" value={at('q')} onChange={(e) => show({ q: e.target.value })} />
        <Choice label="Status" value={at('status')} onChange={(status) => show({ status })} options={picks(STATUS)} none="All" />
        <Choice label="Department" value={at('department')} onChange={(department) => show({ department })} options={offered('department')} none="All" />
        <Choice label="Team" value={at('team')} onChange={(team) => show({ team })} options={offered('team')} none="All" />
        <Choice label="Employment type" value={at('type')} onChange={(type) => show({ type })} options={employment.offered(at('type'))} none="All" />
      </Box>
      <Loaded state={state}>
        {(page) => page.total === 0 ? (
          <Box>
            <Typography color="text.secondary">{filtered ? 'No employee matches.' : 'No employees yet. Add the first one.'}</Typography>
            {filtered && <Button size="small" color="inherit" onClick={() => show({ q: '', status: '', department: '', team: '', type: '' })}>Clear filters</Button>}
          </Box>
        ) : (
          <Paper variant="outlined">
            <ScrollBox label="Employees">
              <Table size="small" aria-label="Employees">
                <TableHead>
                  <TableRow>
                    {COLUMNS.map(([name, key]) => (
                      <TableCell key={name} sortDirection={sort === key ? dir : false}>
                        {key === null ? name : (
                          <TableSortLabel active={sort === key} direction={sort === key ? dir : 'asc'}
                            onClick={() => show({ sort: key, dir: sort === key && dir === 'asc' ? 'desc' : 'asc' })}>{name}</TableSortLabel>
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {page.items.map((e) => (
                    <OpenRow key={e.id} onOpen={() => onOpen(e.id)}>
                      <TableCell>
                        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                          <Avatar src={photoUrl(org, e.id, e.photo)} alt="" aria-hidden>{e.name.slice(0, 1)}</Avatar>
                          <div>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>{e.name}</Typography>
                            <Typography variant="caption" color="text.secondary">{[e.employeeCode, e.email].filter(Boolean).join(' · ')}</Typography>
                          </div>
                        </Stack>
                      </TableCell>
                      <TableCell>{e.jobTitle}</TableCell>
                      <TableCell>{e.department}</TableCell>
                      <TableCell>{e.team}</TableCell>
                      <TableCell>{e.manager?.name}</TableCell>
                      <TableCell>{employment.label(e.employmentType)}</TableCell>
                      <TableCell>{e.joinDate && formatDate(e.joinDate)}</TableCell>
                      <TableCell><StatusChip label={label(STATUS, e.status)} tone={STATUS_TONE[e.status]} /></TableCell>
                    </OpenRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
            <Pager total={page.total} page={page.page} onPage={(next) => show({ page: String(next) })} />
          </Paper>
        )}
      </Loaded>
    </Stack>
  );
}
