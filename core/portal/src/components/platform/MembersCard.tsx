import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import Edit from '@mui/icons-material/EditOutlined';
import Key from '@mui/icons-material/KeyOutlined';
import PersonAdd from '@mui/icons-material/PersonAddOutlined';
import AdminPanel from '@mui/icons-material/AdminPanelSettingsOutlined';
import {
  Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, IconButton, Stack, Table, TableBody,
  TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography,
} from '@mui/material';
import { useState } from 'react';
import { api } from '../../api.ts';
import { AccessDialog } from './AccessDialog.tsx';
import { MemberDialog } from './MemberDialog.tsx';
import { RoleChip, type Catalog, type Member, type OrgDetail } from './shared.tsx';

type Props = Readonly<{ org: OrgDetail; catalog: Catalog | null; onChanged: () => void }>;

/** Who belongs to the organization and which portals each person may open. */
export function MembersCard({ org, catalog, onChanged }: Props) {
  const [editing, setEditing] = useState<Member | 'new' | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [access, setAccess] = useState<Member | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const portalName = (id: string) => catalog?.apps.find((a) => a.id === id)?.name ?? id;

  const remove = async (member: Member) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/platform/orgs/${org.slug}/members/${encodeURIComponent(member.email)}`, { method: 'DELETE' });
      setRemoving(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1, flexWrap: 'wrap', rowGap: 1 }}>
          <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
            <Typography variant="h6" component="h3">Members ({org.members.length})</Typography>
            <Typography variant="caption" color="text.secondary">Give admin access to create their account and email the login details, or invite a person who signs up with that email.</Typography>
          </Box>
          <Button variant="outlined" startIcon={<AdminPanel />} onClick={() => setAccess('new')}>Give admin access</Button>
          <Button variant="contained" startIcon={<PersonAdd />} onClick={() => setEditing('new')}>Invite person</Button>
        </Stack>
        {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
        {org.members.length === 0 ? (
          <Typography variant="body2" color="text.secondary">Nobody yet. Invite the organization's owner first.</Typography>
        ) : (
          <TableContainer>
            <Table sx={{ '& td, & th': { px: { xs: 0.75, sm: 1.5 } } }}>
              <TableHead>
                <TableRow>
                  <TableCell>Email</TableCell>
                  <TableCell>Role</TableCell>
                  <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Portals</TableCell>
                  <TableCell align="right" aria-label="Actions" />
                </TableRow>
              </TableHead>
              <TableBody>
                {org.members.map((m) => (
                  <TableRow key={m.email}>
                    <TableCell sx={{ wordBreak: 'break-all', minWidth: 100 }}>
                      {m.email}
                      <Typography variant="caption" color="text.secondary" sx={{ display: { xs: 'block', sm: 'none' }, wordBreak: 'normal' }}>
                        {m.role !== 'member' ? 'Every portal' : m.portals.map(portalName).join(', ') || 'No portals'}
                      </Typography>
                    </TableCell>
                    <TableCell><RoleChip role={m.role} /></TableCell>
                    <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                      {m.role !== 'member' ? (
                        <Typography variant="body2" color="text.secondary">Every portal</Typography>
                      ) : m.portals.length === 0 ? (
                        <Typography variant="body2" color="warning.main">No portals</Typography>
                      ) : (
                        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                          {m.portals.map((p) => <Chip key={p} label={portalName(p)} variant="outlined" />)}
                        </Stack>
                      )}
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      <Tooltip title="Send login details"><IconButton onClick={() => setAccess(m)} aria-label={`Send login details to ${m.email}`}><Key fontSize="small" /></IconButton></Tooltip>
                      <Tooltip title="Edit role and portals"><IconButton onClick={() => setEditing(m)} aria-label={`Edit ${m.email}`}><Edit fontSize="small" /></IconButton></Tooltip>
                      <Tooltip title="Remove from organization"><IconButton color="error" onClick={() => setRemoving(m)} aria-label={`Remove ${m.email}`}><DeleteOutline fontSize="small" /></IconButton></Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </CardContent>
      {editing && (
        <MemberDialog
          slug={org.slug} orgName={org.name} member={editing === 'new' ? null : editing} catalog={catalog}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }}
        />
      )}
      {access && (
        <AccessDialog
          slug={org.slug} orgName={org.name} member={access === 'new' ? null : access}
          onClose={() => setAccess(null)} onDone={() => { setAccess(null); onChanged(); }}
        />
      )}
      <Dialog open={removing !== null} onClose={busy ? undefined : () => setRemoving(null)} fullWidth maxWidth="xs" aria-labelledby="remove-member-title">
        <DialogTitle id="remove-member-title">Remove {removing?.email}?</DialogTitle>
        <DialogContent>
          <DialogContentText variant="body2">They lose access to every portal of {org.name}. Their account on this site stays.</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRemoving(null)} disabled={busy}>Cancel</Button>
          <Button variant="contained" color="error" onClick={() => removing && void remove(removing)} disabled={busy}>{busy ? 'Removing…' : 'Remove'}</Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}
