import CancelIcon from '@mui/icons-material/Cancel';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { Box, Button, Card, Stack, Typography } from '@mui/material';
import type { RowAction } from './ConnectionRow.tsx';
import type { AttentionItem, Connection } from './types.ts';

const LABEL: Record<AttentionItem['action'], string> = { on: 'Switch on', authorize: 'Authorize', test: 'Test', balance: 'Check credit', diagnostics: 'Diagnostics', models: 'Models' };

type Props = Readonly<{ items: AttentionItem[]; connections: Connection[]; canManage: boolean; busy: string | null; act: (c: Connection, action: RowAction) => void }>;

/** What somebody should look at, worst first, each with the button that helps. Nothing to look at shows nothing. */
export function Attention({ items, connections, canManage, busy, act }: Props) {
  if (items.length === 0) return null;
  return (
    <Box component="section" aria-label="Needs attention">
      <Typography variant="h3" component="h2" sx={{ mb: 0.5 }}>
        Needs attention
      </Typography>
      <Card variant="outlined">
        {items.map((item) => {
          const c = connections.find((x) => x.id === item.connection);
          return (
            <Stack key={`${item.connection}-${item.reason}-${item.text}`} direction="row" sx={{ alignItems: 'center', gap: 1.25, px: 1.5, py: 1, '& + &': { borderTop: 1, borderColor: 'divider' } }}>
              {item.level === 'error' ? <CancelIcon color="error" fontSize="small" titleAccess="Not working" /> : <WarningAmberIcon color="warning" fontSize="small" titleAccess="Soon a problem" />}
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <Typography variant="subtitle2">{item.name}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                  {item.text}
                </Typography>
              </Box>
              {canManage && c && (
                <Button size="small" variant="outlined" onClick={() => act(c, item.action)} disabled={busy === c.id} aria-label={`${LABEL[item.action]}: ${item.name}`} sx={{ flexShrink: 0 }}>
                  {LABEL[item.action]}
                </Button>
              )}
            </Stack>
          );
        })}
      </Card>
    </Box>
  );
}
