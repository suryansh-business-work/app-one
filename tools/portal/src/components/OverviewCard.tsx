import { alpha, Box, Button, Card, CardContent, Chip, Stack, Tooltip, Typography } from '@mui/material';
import { useState, type ReactNode } from 'react';
import { api, type AgentKind, type AgentStatus, type Overview } from '../api.ts';
import { accent } from '../theme.ts';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', py: 1.1, gap: 2 }}>
      <Typography color="text.secondary" variant="body2">{label}</Typography>
      <Box sx={{ fontWeight: 600, fontSize: 14, textAlign: 'right', minWidth: 0 }}>{children}</Box>
    </Stack>
  );
}

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return <Chip size="small" label={label} color={ok ? 'success' : 'warning'} variant="outlined" />;
}

function AgentRow({ kind, status, onChanged }: { kind: AgentKind; status: AgentStatus; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const label = kind === 'claude' ? 'Claude Code' : 'Codex';

  const link = async () => {
    try {
      await api(`/skills/${kind}/link`, { method: 'POST' });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Linking failed');
    }
  };

  let value: ReactNode = <StatusPill ok label="Ready" />;
  if (!status.binary) value = <StatusPill ok={false} label="CLI not found" />;
  else if (!status.skillLinked) value = <Button size="small" variant="outlined" onClick={() => void link()}>Link skills</Button>;

  return (
    <Row label={label}>
      <Tooltip title={error ?? status.binary ?? ''}>{<span>{value}</span>}</Tooltip>
    </Row>
  );
}

export function OverviewCard({ overview, onChanged }: { overview: Overview; onChanged: () => void }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
          <Typography variant="h6" component="h3">Overview</Typography>
          <Chip
            size="small" label={overview.db.connected ? 'All systems ready' : 'Database offline'}
            sx={{ bgcolor: alpha(accent.main, 0.14), color: accent.light, border: 1, borderColor: alpha(accent.main, 0.45) }}
          />
        </Stack>
        <Row label="Standards">{overview.standardsCount}</Row>
        <Row label="Config files">{overview.filesCount - overview.standardsCount}</Row>
        <Row label="Projects created">{overview.jobs.total}</Row>
        <Row label="Runs in progress">{overview.jobs.running}</Row>
        <Row label="Database"><StatusPill ok={overview.db.connected} label={overview.db.connected ? 'MongoDB connected' : 'Offline'} /></Row>
        <AgentRow kind="claude" status={overview.agents.claude} onChanged={onChanged} />
        <AgentRow kind="codex" status={overview.agents.codex} onChanged={onChanged} />
        <Row label="Repository">
          <Typography variant="body2" noWrap title={overview.repoRoot} sx={{ maxWidth: 220, fontWeight: 600, direction: 'rtl' }}>{overview.repoRoot}</Typography>
        </Row>
      </CardContent>
    </Card>
  );
}
