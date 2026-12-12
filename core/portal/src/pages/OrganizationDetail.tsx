import ArrowBack from '@mui/icons-material/ArrowBack';
import { Alert, Box, Button, Link as MuiLink, Skeleton, Stack, Typography } from '@mui/material';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApi } from '../api.ts';
import { DeleteOrgCard } from '../components/platform/DeleteOrgCard.tsx';
import { LogoCard } from '../components/platform/LogoCard.tsx';
import { MembersCard } from '../components/platform/MembersCard.tsx';
import { OrgSettingsCard } from '../components/platform/OrgSettingsCard.tsx';
import { OrgLogo, OrgStatusChip, type Catalog, type OrgDetail } from '../components/platform/shared.tsx';
import { formatDateTime } from '../dates.tsx';
import { monoFont } from '../theme.ts';

/** One organization: details, logo, members and the danger zone (platform admins). */
export function OrganizationDetailPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const { data: org, error, reload } = useApi<OrgDetail>(`/platform/orgs/${encodeURIComponent(slug)}`);
  const { data: catalog } = useApi<Catalog>('/platform/catalog');

  const back = <MuiLink component={Link} to="/organizations" variant="body2" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}><ArrowBack sx={{ fontSize: 16 }} />Organizations</MuiLink>;

  if (error) {
    return (
      <Stack spacing={1.5}>
        {back}
        <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>
      </Stack>
    );
  }
  if (!org) return <Stack spacing={1.5}>{back}<Skeleton variant="rounded" height={240} /></Stack>;

  return (
    <Stack spacing={1.5} sx={{ maxWidth: 1100 }}>
      {back}
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0 }}>
        <OrgLogo name={org.name} logoUrl={org.logoUrl} size={44} />
        <Box sx={{ minWidth: 0, flexGrow: 1 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
            <Typography variant="h4" component="h2" sx={{ wordBreak: 'break-word' }}>{org.name}</Typography>
            <OrgStatusChip status={org.status} />
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            <Box component="span" sx={{ fontFamily: monoFont }}>{org.slug}</Box> · updated {formatDateTime(org.updatedAt)}
          </Typography>
        </Box>
      </Stack>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, gap: 1.5, alignItems: 'start' }}>
        <OrgSettingsCard key={org.version} org={org} onSaved={() => void reload()} onReload={() => void reload()} />
        <LogoCard org={org} onChanged={() => void reload()} />
      </Box>
      <MembersCard org={org} catalog={catalog} onChanged={() => void reload()} />
      <DeleteOrgCard org={org} onDeleted={() => void navigate('/organizations', { replace: true })} />
    </Stack>
  );
}
