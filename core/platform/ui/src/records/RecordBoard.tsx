import MoreVert from '@mui/icons-material/MoreVert';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { t } from '../i18n/texts.ts';
import { recordTitle } from '../fields.ts';
import { ScrollBox } from '../kit/ScrollBox.tsx';
import { tokens } from '../theme.ts';
import type { BoardColumn, Module, PortalRecord, SessionApp } from '../types.ts';
import { FieldValue } from './FieldValue.tsx';
import { SourceChip } from './SourceChip.tsx';

type Props = Readonly<{
  module: Module; columns: BoardColumn[]; apps: readonly SessionApp[];
  onOpen: (record: PortalRecord) => void; onMove?: (record: PortalRecord, value: string) => void;
}>;

/**
 * Board grouped by the module's board field. Cards move with a "Move to" menu instead of dragging, so every action
 * works by keyboard and screen reader.
 */
export function RecordBoard({ module, columns, apps, onOpen, onMove }: Props) {
  const [menu, setMenu] = useState<{ anchor: HTMLElement; record: PortalRecord } | null>(null);
  const details = module.fields.filter((field) => field.list && field.key !== module.titleField && field.key !== module.boardField).slice(0, 3);
  const current = menu ? menu.record.values[module.boardField ?? ''] : null;

  return (
    <ScrollBox label={module.name} sx={{ display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(260px, 1fr)', gap: 1.5, pb: 1 }}>
      {columns.map((column) => (
        <Box key={column.value || 'other'} component="section" aria-label={`${column.label}: ${column.total}`} sx={{ bgcolor: tokens.raised, border: 1, borderColor: 'divider', borderRadius: 1, p: 1, minHeight: 160 }}>
          <Stack direction="row" sx={{ alignItems: 'center', mb: 0.75, px: 0.5 }}>
            <Typography variant="subtitle2" sx={{ flexGrow: 1 }} noWrap>{column.label}</Typography>
            <Chip label={column.total} sx={{ bgcolor: tokens.card }} />
          </Stack>
          <Stack spacing={1}>
            {column.items.map((record) => (
              <Card key={record.id} sx={{ position: 'relative' }}>
                <CardActionArea onClick={() => onOpen(record)} sx={{ p: 1.5, pr: 6 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{recordTitle(module.titleField, record, t('Untitled {{record}}', { record: module.singular.toLowerCase() }))}</Typography>
                  {record.source && <Box sx={{ ml: -0.75, mt: 0.25 }}><SourceChip source={record.source} apps={apps} /></Box>}
                  {details.map((field) => (
                    <Stack key={field.key} direction="row" spacing={0.75} sx={{ alignItems: 'center', mt: 0.5, fontSize: '0.8125rem', minWidth: 0 }}>
                      <Typography variant="caption" sx={{ flexShrink: 0 }}>{field.label}</Typography>
                      <Box sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><FieldValue field={field} value={record.values[field.key]} link={record.refs?.[field.key]} /></Box>
                    </Stack>
                  ))}
                </CardActionArea>
                {onMove && <IconButton
                  aria-label={t('Move {{record}}', { record: recordTitle(module.titleField, record, module.singular) })} onClick={(event) => setMenu({ anchor: event.currentTarget, record })}
                  sx={{ position: 'absolute', top: 4, right: 4 }}
                >
                  <MoreVert fontSize="small" />
                </IconButton>}
              </Card>
            ))}
            {column.total > column.items.length && <Typography variant="caption" sx={{ px: 0.5 }}>{t('{{count}} more; use the table to see all.', { count: column.total - column.items.length })}</Typography>}
            {column.total === 0 && <Typography variant="caption" sx={{ px: 0.5 }}>{t('Nothing here.')}</Typography>}
          </Stack>
        </Box>
      ))}
      {menu && onMove && (
        <Menu anchorEl={menu.anchor} open onClose={() => setMenu(null)}>
          <MenuItem disabled>{t('Move to')}</MenuItem>
          {columns.filter((column) => column.value !== '' && column.value !== current).map((column) => (
            <MenuItem key={column.value} onClick={() => { onMove(menu.record, column.value); setMenu(null); }}>{column.label}</MenuItem>
          ))}
        </Menu>
      )}
    </ScrollBox>
  );
}
