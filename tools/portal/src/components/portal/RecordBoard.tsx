import MoreVert from '@mui/icons-material/MoreVert';
import { Box, Card, CardActionArea, Chip, IconButton, Menu, MenuItem, Stack, Typography } from '@mui/material';
import { useState } from 'react';
import type { ModuleDef } from '../../../server/portals/types.ts';
import type { BoardColumn, RecordView } from './api.ts';
import { FieldValue } from './FieldValue.tsx';

type Props = Readonly<{ module: ModuleDef; columns: BoardColumn[]; onOpen: (record: RecordView) => void; onMove: (record: RecordView, value: string) => void }>;

/**
 * Board grouped by the module's board field (for example lead stage). Cards move with a "Move to" menu instead of
 * dragging, so every action works by keyboard and screen reader (WCAG 2.2 Dragging Movements).
 */
export function RecordBoard({ module, columns, onOpen, onMove }: Props) {
  const [menu, setMenu] = useState<{ anchor: HTMLElement; record: RecordView } | null>(null);
  const title = module.fields.find((field) => field.key === module.titleField);
  const details = module.fields.filter((field) => field.list && field.key !== module.titleField && field.key !== module.boardField).slice(0, 3);
  const current = menu ? menu.record.values[module.boardField ?? ''] : null;

  return (
    <Box sx={{ display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(240px, 1fr)', gap: 1.5, overflowX: 'auto', pb: 1 }}>
      {columns.map((column) => (
        <Box key={column.value} component="section" aria-label={`${column.label}: ${column.total}`} sx={{ bgcolor: 'action.hover', border: 1, borderColor: 'divider', borderRadius: 1, p: 1, minHeight: 200 }}>
          <Stack direction="row" sx={{ alignItems: 'center', mb: 1, px: 0.5 }}>
            <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>{column.label}</Typography>
            <Chip size="small" label={column.total} />
          </Stack>
          <Stack spacing={1}>
            {column.items.map((record) => (
              <Card key={record.id} sx={{ position: 'relative' }}>
                <CardActionArea onClick={() => onOpen(record)} sx={{ p: 1.25, pr: 4.5 }}>
                  <Typography sx={{ fontWeight: 600 }} noWrap>{title ? String(record.values[title.key] ?? 'Untitled') : record.id}</Typography>
                  {details.map((field) => (
                    <Stack key={field.key} direction="row" spacing={0.75} sx={{ alignItems: 'center', mt: 0.5, fontSize: 13 }}>
                      <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>{field.label}</Typography>
                      <Box sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}><FieldValue field={field} value={record.values[field.key]} /></Box>
                    </Stack>
                  ))}
                </CardActionArea>
                <IconButton aria-label={`Move ${String(record.values[module.titleField] ?? '')}`} onClick={(event) => setMenu({ anchor: event.currentTarget, record })} sx={{ position: 'absolute', top: 6, right: 6 }}>
                  <MoreVert fontSize="small" />
                </IconButton>
              </Card>
            ))}
            {column.total > column.items.length && <Typography variant="caption" color="text.secondary" sx={{ px: 0.5 }}>{column.total - column.items.length} more; use the table view to see all.</Typography>}
            {column.total === 0 && <Typography variant="caption" color="text.secondary" sx={{ px: 0.5 }}>Nothing here.</Typography>}
          </Stack>
        </Box>
      ))}
      <Menu anchorEl={menu?.anchor} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem disabled>Move to</MenuItem>
        {columns.filter((column) => column.value !== '__other' && column.value !== current).map((column) => (
          <MenuItem key={column.value} onClick={() => { if (menu) onMove(menu.record, column.value); setMenu(null); }}>{column.label}</MenuItem>
        ))}
      </Menu>
    </Box>
  );
}
