import AdminPanelSettings from '@mui/icons-material/AdminPanelSettingsOutlined';
import { Alert, Box, Button, Link, Skeleton, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { useApi } from '../api.ts';
import type { Catalog } from '../components/platform/shared.tsx';
import { monoFont } from '../theme.ts';

/** One node of the tree: a connector line from its parent, a title line and a use-case subtitle. */
function Node({ title, subtitle, level, children }: Readonly<{ title: ReactNode; subtitle: string; level: 0 | 1 | 2; children?: ReactNode }>) {
  return (
    <Box component="li" sx={{
      position: 'relative', listStyle: 'none', pl: level === 0 ? 0 : 2.25, pt: level === 2 ? 0.75 : 1,
      // Connector: a vertical line down the parent's children, and a short elbow into this node.
      ...(level > 0 && {
        '&::before': { content: '""', position: 'absolute', left: 0, top: 0, bottom: 0, borderLeft: 1, borderColor: 'divider' },
        '&:last-of-type::before': { bottom: 'auto', height: level === 2 ? 16 : 18 },
        '&::after': { content: '""', position: 'absolute', left: 0, top: level === 2 ? 16 : 18, width: 12, borderTop: 1, borderColor: 'divider' },
      }),
    }}>
      <Box sx={{ minWidth: 0 }}>
        {title}
        <Typography variant={level === 2 ? 'caption' : 'body2'} color="text.secondary" sx={{ display: 'block', lineHeight: 1.4 }}>{subtitle}</Typography>
      </Box>
      {children && <Box component="ul" sx={{ m: 0, p: 0, ml: level === 0 ? 0.75 : 0.75 }}>{children}</Box>}
    </Box>
  );
}

/** The whole platform as a tree: the super-admin, the portal groups, and each portal with its address and use case. */
export function AppsPage() {
  const { data, error, reload } = useApi<Catalog>('/platform/catalog');

  return (
    <Stack spacing={1.5} sx={{ maxWidth: 900 }}>
      <Box>
        <Typography variant="h4" component="h2">Apps</Typography>
        <Typography variant="body2" color="text.secondary">Every app of the platform and what it is for. Each organization opens the portals at its own address.</Typography>
      </Box>
      {error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={320} />}
      {data && (
        <Box component="ul" aria-label="Platform apps" sx={{ m: 0, p: 1.5, bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1, overflowWrap: 'anywhere' }}>
          <Node
            level={0}
            title={(
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <AdminPanelSettings fontSize="small" color="primary" />
                <Typography sx={{ fontWeight: 700 }}>{data.superadmin.name}</Typography>
                <Typography variant="body2" color="text.secondary">·</Typography>
                <Typography variant="body2" sx={{ fontFamily: monoFont, fontSize: 12 }}>{data.superadmin.host}</Typography>
              </Stack>
            )}
            subtitle={data.superadmin.summary}
          >
            {data.groups.map((group) => {
              const apps = data.apps.filter((a) => a.group === group.id);
              return (
                <Node
                  key={group.id} level={1} subtitle={group.summary}
                  title={<Typography variant="body2" sx={{ fontWeight: 700 }}>{group.name} <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>({apps.length})</Box></Typography>}
                >
                  {apps.map((app) => (
                    <Node
                      key={app.id} level={2} subtitle={app.summary}
                      title={(
                        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>{app.name}</Typography>
                          <Link href={app.url} target="_blank" rel="noopener" variant="caption" sx={{ fontFamily: monoFont }}>{app.id}.{data.domain}</Link>
                        </Stack>
                      )}
                    />
                  ))}
                </Node>
              );
            })}
          </Node>
        </Box>
      )}
    </Stack>
  );
}
