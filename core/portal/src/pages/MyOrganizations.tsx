import OpenInNew from '@mui/icons-material/OpenInNew';
import { Alert, Box, Button, Card, CardContent, Skeleton, Stack, Typography } from '@mui/material';
import { useApi } from '../api.ts';
import { OrgLogo, OrgStatusChip, RoleChip, type MyOrgs } from '../components/platform/shared.tsx';

/** The launcher: each organization the person belongs to, with the portals they may open. */
export function MyOrganizationsPage() {
  const { data, error, reload } = useApi<MyOrgs>('/platform/me');

  return (
    <Stack spacing={1.5} sx={{ maxWidth: 1100 }}>
      <Box>
        <Typography variant="h4" component="h2">My organizations</Typography>
        <Typography variant="body2" color="text.secondary">
          {data?.admin ? 'As a platform administrator you can open every organization.' : 'Open a portal of an organization you belong to.'}
        </Typography>
      </Box>
      {error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={160} />}
      {data && data.orgs.length === 0 && (
        <Alert severity="info">You have not been added to an organization yet. Ask your administrator.</Alert>
      )}
      {data?.orgs.map((org) => (
        <Card key={org.slug}>
          <CardContent>
            <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', mb: 1, minWidth: 0 }}>
              <OrgLogo name={org.name} logoUrl={org.logoUrl} size={36} />
              <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                <Typography sx={{ fontWeight: 700, wordBreak: 'break-word' }}>{org.name}</Typography>
                <Typography variant="caption" color="text.secondary">{org.portals.length} portal{org.portals.length === 1 ? '' : 's'}</Typography>
              </Box>
              <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', justifyContent: 'flex-end', rowGap: 0.5 }}>
                <RoleChip role={org.role} />
                {org.status !== 'active' && <OrgStatusChip status={org.status} />}
              </Stack>
            </Stack>
            {org.portals.length === 0 ? (
              <Typography variant="body2" color="text.secondary">No portals yet. Ask your administrator to give you access.</Typography>
            ) : (
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(128px, 1fr))', gap: 0.75 }}>
                {org.portals.map((portal) => (
                  <Button
                    key={portal.id} variant="outlined" href={portal.url} endIcon={<OpenInNew sx={{ fontSize: '14px !important' }} />}
                    sx={{ justifyContent: 'space-between', minWidth: 0, '& .MuiButton-endIcon': { ml: 0.5 } }}
                  >
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{portal.name}</Box>
                  </Button>
                ))}
              </Box>
            )}
          </CardContent>
        </Card>
      ))}
    </Stack>
  );
}
