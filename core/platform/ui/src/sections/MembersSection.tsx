import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { msg, t } from '../i18n/texts.ts';
import { orgApi, useApi } from '../api.ts';
import { usePortal } from '../context.ts';
import type { Member, OrgRole } from '../types.ts';
import { SectionHeader } from './SectionHeader.tsx';

const ROLES: Readonly<Record<OrgRole, string>> = { owner: msg('Owner'), admin: msg('Admin'), member: msg('Member') };

/** Read-only list of the organization's members and the portals each may open. Access is managed in the super-admin. */
export function MembersSection({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const { data, error, reload } = useApi<{ items: Member[] }>(`${orgApi(org.slug)}/members`);
  const appName = (id: string) => t(session.apps.find((app) => app.id === id)?.name ?? id);
  const admin = session.superadmin.name || t('super-admin');
  const everyPortal = (member: Member) => member.role === 'owner' || member.role === 'admin';

  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description={t('People in {{org}} and the portals they may open.', { org: org.name })} />
      <Alert severity="info">
        {t('Members and their access are managed in the {{admin}}.', { admin })}
        {session.user.admin && <> <Link href={session.superadmin.url}>{t('Open the {{admin}}', { admin })}</Link>.</>}
      </Alert>
      {error && <Alert severity="error" action={<Button color="inherit" onClick={reload}>{t('Retry')}</Button>}>{error.message}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={200} />}
      {data && (
        <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper', overflowX: 'auto' }}>
          <Table aria-label={t('Members')}>
            <TableHead><TableRow><TableCell>{t('Email')}</TableCell><TableCell>{t('Role')}</TableCell><TableCell>{t('Portals')}</TableCell></TableRow></TableHead>
            <TableBody>
              {data.items.length === 0 && (
                <TableRow><TableCell colSpan={3}><Typography variant="body2" color="text.secondary" sx={{ py: 2, textAlign: 'center' }}>{t('No members yet.')}</Typography></TableCell></TableRow>
              )}
              {data.items.map((member) => (
                <TableRow key={member.email}>
                  <TableCell sx={{ fontWeight: 600, wordBreak: 'break-all' }}>{member.email}</TableCell>
                  <TableCell>{t(ROLES[member.role])}</TableCell>
                  <TableCell>
                    {everyPortal(member)
                      ? <Typography variant="body2" color="text.secondary">{t('Every portal')}</Typography>
                      : (
                        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                          {member.portals.map((id) => <Chip key={id} variant="outlined" label={appName(id)} />)}
                          {member.portals.length === 0 && <Typography variant="body2" color="text.secondary">{t('None')}</Typography>}
                        </Stack>
                      )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}
    </Stack>
  );
}
