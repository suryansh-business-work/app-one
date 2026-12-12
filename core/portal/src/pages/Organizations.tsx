import Add from '@mui/icons-material/Add';
import Search from '@mui/icons-material/Search';
import { Alert, Box, Button, InputAdornment, Paper, Skeleton, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../api.ts';
import { NewOrgDialog } from '../components/platform/NewOrgDialog.tsx';
import { OrgLogo, OrgStatusChip, type Org } from '../components/platform/shared.tsx';
import { formatRelative } from '../dates.tsx';
import { monoFont } from '../theme.ts';

/** Every client organization (platform admins). */
export function OrganizationsPage() {
  const navigate = useNavigate();
  const { data, error, reload } = useApi<Org[]>('/platform/orgs');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data ?? []).filter((o) => !q || o.name.toLowerCase().includes(q) || o.slug.includes(q));
  }, [data, query]);

  const open = (org: Org) => void navigate(`/organizations/${org.slug}`);

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography variant="h4" component="h2">Organizations</Typography>
          <Typography variant="body2" color="text.secondary">Client organizations, their logos and who may open which portal.</Typography>
        </Box>
        <Button variant="contained" startIcon={<Add />} onClick={() => setCreating(true)}>New organization</Button>
      </Stack>
      <TextField
        placeholder="Search by name or address" value={query} onChange={(event) => setQuery(event.target.value)} sx={{ maxWidth: 360 }}
        slotProps={{ htmlInput: { 'aria-label': 'Search organizations' }, input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }}
      />
      {error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={160} />}
      {data && data.length === 0 && <Alert severity="info">No organizations yet. Create the first one to invite people to its portals.</Alert>}
      {data && data.length > 0 && (
        <TableContainer component={Paper} variant="outlined">
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Organization</TableCell>
                <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Address</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Members</TableCell>
                <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Updated</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((org) => (
                <TableRow
                  key={org.slug} hover tabIndex={0} aria-label={`Open ${org.name}`} onClick={() => open(org)}
                  onKeyDown={(event) => { if (event.key === 'Enter') open(org); }}
                  sx={{ cursor: 'pointer', '&:focus-visible': { outline: 2, outlineColor: 'secondary.main', outlineOffset: -2 } }}
                >
                  <TableCell>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                      <OrgLogo name={org.name} logoUrl={org.logoUrl} />
                      <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: 'break-word' }}>{org.name}</Typography>
                    </Stack>
                  </TableCell>
                  <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' }, fontFamily: monoFont, fontSize: 12 }}>{org.slug}</TableCell>
                  <TableCell><OrgStatusChip status={org.status} /></TableCell>
                  <TableCell align="right">{org.memberCount}</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' }, color: 'text.secondary' }}>{formatRelative(org.updatedAt)}</TableCell>
                </TableRow>
              ))}
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={5} sx={{ color: 'text.secondary' }}>No organization matches “{query}”.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      <NewOrgDialog open={creating} onClose={() => setCreating(false)} onCreated={(org) => { setCreating(false); void navigate(`/organizations/${org.slug}`); }} />
    </Stack>
  );
}
