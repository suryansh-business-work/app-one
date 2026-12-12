import CheckCircle from '@mui/icons-material/CheckCircleOutlined';
import ErrorOutline from '@mui/icons-material/ErrorOutlineOutlined';
import HelpOutline from '@mui/icons-material/HelpOutlineOutlined';
import PowerOff from '@mui/icons-material/PowerSettingsNewOutlined';
import WarningAmber from '@mui/icons-material/WarningAmberOutlined';
import { Chip, Stack, Tooltip } from '@mui/material';
import type { ReactElement } from 'react';
import type { HealthStatus, IntegrationHealth } from '../../../server/portals/health.ts';

/** Status chips always pair the colour with an icon and the integration name, never colour alone. */
const LOOK: Record<HealthStatus, { color: 'success' | 'warning' | 'error' | 'default'; icon: ReactElement; label: string }> = {
  healthy: { color: 'success', icon: <CheckCircle />, label: 'Healthy' },
  warning: { color: 'warning', icon: <WarningAmber />, label: 'Warning' },
  failing: { color: 'error', icon: <ErrorOutline />, label: 'Failing' },
  unverified: { color: 'default', icon: <HelpOutline />, label: 'Not verified' },
  off: { color: 'default', icon: <PowerOff />, label: 'Off' },
};

export function HealthChips({ items }: Readonly<{ items: IntegrationHealth[] }>) {
  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
      {items.map((item) => {
        const look = LOOK[item.status];
        return (
          <Tooltip key={item.id} title={`${look.label}: ${item.detail}`}>
            <Chip size="small" icon={look.icon} color={look.color} variant={item.status === 'off' ? 'outlined' : 'filled'} label={item.name} sx={{ opacity: item.status === 'off' ? 0.7 : 1 }} />
          </Tooltip>
        );
      })}
    </Stack>
  );
}
