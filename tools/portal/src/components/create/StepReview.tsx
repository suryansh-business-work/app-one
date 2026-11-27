import { Box, Chip, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { getDef } from '../../../server/catalog/index.ts';
import { joinPath, toSlug } from '../../api.ts';
import { monoFont } from '../../theme.ts';
import { BrandIcon } from '../integrations/BrandIcon.tsx';
import type { WizardState } from './wizardState.ts';

function Row({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ py: 1, borderBottom: 1, borderColor: 'divider' }}>
      <Typography variant="body2" color="text.secondary" sx={{ width: 160, flexShrink: 0 }}>{label}</Typography>
      <Box sx={{ minWidth: 0 }}>{children}</Box>
    </Stack>
  );
}

export function StepReview({ state, appsDir, requiredIds }: Readonly<{ state: WizardState; appsDir: string; requiredIds: string[] }>) {
  const slug = toSlug(state.name);
  const ids = [...new Set([...requiredIds, ...state.integrations])];
  const host = (value: string) => value || <Typography component="span" variant="body2" color="text.secondary">not set</Typography>;
  return (
    <Box>
      <Row label="App">{state.name} <Typography component="span" variant="caption" color="text.secondary" sx={{ fontFamily: monoFont }}>({joinPath(appsDir, slug)})</Typography></Row>
      <Row label="Agent">{state.agent === 'claude' ? 'Claude Code' : 'Codex'}</Row>
      <Row label="Slack channel">{state.slackChannelId || 'Default channel'}</Row>
      {(['staging', 'production'] as const).map((env) => (
        <Row key={env} label={`${env[0]?.toUpperCase()}${env.slice(1)} hosts`}>
          <Typography variant="body2" sx={{ fontFamily: monoFont, fontSize: 12 }}>{host(state.domains[env].appDomain)} · {host(state.domains[env].apiDomain)}</Typography>
        </Row>
      ))}
      <Row label="Integrations">
        <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.75 }}>
          {ids.map((id) => {
            const def = getDef(id);
            return def ? <Chip key={id} size="small" avatar={<BrandIcon def={def} size={20} />} label={def.name} /> : null;
          })}
        </Stack>
      </Row>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
        Next: the agent scaffolds the app (several minutes). Then open the app to push it to GitHub, sync environments, apply DNS and start a test release.
      </Typography>
    </Box>
  );
}
