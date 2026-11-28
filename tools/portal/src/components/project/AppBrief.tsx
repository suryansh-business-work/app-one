import { Box, Card, CardContent, Chip, Link, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import type { ProjectConfig } from '../../../server/projectConfig.ts';
import type { AppBrief as Brief } from '../../../server/portals/summary.ts';
import { formatDateTime } from '../../dates.tsx';
import { monoFont } from '../../theme.ts';
import { StatusChip } from '../StatusChip.tsx';

function Row({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', py: 0.9, gap: 2, borderBottom: 1, borderColor: 'divider' }}>
      <Typography color="text.secondary" variant="body2" sx={{ flexShrink: 0 }}>{label}</Typography>
      <Box sx={{ fontWeight: 600, fontSize: 13.5, textAlign: 'right', minWidth: 0, wordBreak: 'break-all' }}>{children}</Box>
    </Stack>
  );
}

const mono = (value: string) => <span style={{ fontFamily: monoFont, fontSize: 12 }}>{value}</span>;

/** The app at a glance: status, domains, store identifiers, repository and how complete each environment is. */
export function AppBrief({ config, brief }: Readonly<{ config: ProjectConfig; brief: Brief | null }>) {
  const { project } = config;
  const production = brief?.domains.find((d) => d.environment === 'production');
  const staging = brief?.domains.find((d) => d.environment === 'staging');
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
          <Typography variant="h6" component="h3" sx={{ flexGrow: 1 }}>App brief</Typography>
          <StatusChip status={project.status} />
        </Stack>
        <Row label="Name">{project.displayName} {mono(`(${project.slug})`)}</Row>
        <Row label="Production">{production ? <Link href={`https://${production.app}`} target="_blank" rel="noopener noreferrer">{production.app}</Link> : 'Not set'}</Row>
        {production?.api && <Row label="API">{mono(production.api)}</Row>}
        <Row label="Staging">{staging ? mono(staging.app) : 'Not set'}</Row>
        <Row label="iOS / Android">{brief?.release ? mono(brief.release.iosBundleId === brief.release.androidPackage ? brief.release.iosBundleId : `${brief.release.iosBundleId} · ${brief.release.androidPackage}`) : 'Release settings not saved'}</Row>
        <Row label="Repository">{brief?.release ? mono(`${brief.release.githubRepo} @ ${brief.release.branch}`) : '—'}</Row>
        <Row label="Environments">
          <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end', flexWrap: 'wrap', gap: 0.5 }}>
            {brief?.env.map((env) => (
              <Chip key={env.environment} size="small" color={env.missing ? 'warning' : 'default'} variant="outlined"
                label={`${env.environment}: ${env.variables} vars · ${env.secrets} secrets${env.missing ? ` · ${env.missing} missing` : ''}`} />
            ))}
            {brief?.envError && <Typography variant="caption" color="error">{brief.envError}</Typography>}
          </Stack>
        </Row>
        <Row label="Created with">{project.agent === 'claude' ? 'Claude Code' : 'Codex'} · {formatDateTime(project.startedAt)}</Row>
        <Row label="Location">{mono(project.projectDir)}</Row>
      </CardContent>
    </Card>
  );
}
