import Add from '@mui/icons-material/Add';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import { t } from '../i18n/texts.ts';
import { tokens } from '../theme.ts';

export type TreeNode = {
  id: string;
  parentId: string | null;
  title: string;
  subtitle?: string;
  /** A short label on the card (a status). */
  badge?: string;
  /** Shown quieter, with a dashed frame (a vacant seat). */
  muted?: boolean;
  /** Siblings sort by this, then by title. */
  order?: number;
};

/** The ids of `id`'s descendants (not `id` itself). */
export function descendants(nodes: readonly TreeNode[], id: string): Set<string> {
  const out = new Set<string>();
  const walk = (parent: string) => {
    for (const n of nodes) {
      if (n.parentId === parent && !out.has(n.id)) {
        out.add(n.id);
        walk(n.id);
      }
    }
  };
  walk(id);
  return out;
}

/** May `id` move under `parentId` (null: to the top) without making a loop? */
export function canMove(nodes: readonly TreeNode[], id: string, parentId: string | null): boolean {
  if (parentId === null) return true;
  return parentId !== id && !descendants(nodes, id).has(parentId);
}

/** Top-level nodes: no parent, or a parent that is not in the list. */
function roots(nodes: readonly TreeNode[]): TreeNode[] {
  const ids = new Set(nodes.map((n) => n.id));
  return nodes.filter((n) => n.parentId === null || !ids.has(n.parentId));
}

const sorted = (list: TreeNode[]) => [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title));

const NAME = { display: 'block', fontWeight: 600, minHeight: 24, textAlign: 'left' } as const;

type Props = Readonly<{
  nodes: readonly TreeNode[];
  selected?: string | null;
  onSelect?: (node: TreeNode) => void;
  /** Add a child (or a top-level node with null). Without it, no add buttons. */
  onAdd?: (parentId: string | null) => void;
  /** Drag a card onto another (or onto the top bar) to move it there. Without it, no dragging. */
  onMove?: (id: string, parentId: string | null) => void;
  /** Extra content on each card. */
  extra?: (node: TreeNode) => ReactNode;
  empty?: string;
}>;

/**
 * An org chart you can edit: nested cards, each with its children below it. Click a card (its name is the button for
 * the keyboard) to select it, the + to add a child, or drag a card onto another to move it (never into its own branch).
 */
export function TreeEditor({ nodes, selected, onSelect, onAdd, onMove, extra, empty = t('Nothing here yet.') }: Props) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const drop = (event: DragEvent, parentId: string | null) => {
    event.preventDefault();
    const id = event.dataTransfer.getData('text/plain') || dragging;
    setDragging(null);
    setOver(null);
    // Drop targets exist only with onMove.
    if (id && canMove(nodes, id, parentId) && nodes.find((n) => n.id === id)?.parentId !== parentId) onMove!(id, parentId);
  };
  const target = (key: string, parentId: string | null) => onMove ? {
    onDragOver: (event: DragEvent) => {
      if (dragging && canMove(nodes, dragging, parentId)) {
        event.preventDefault();
        setOver(key);
      }
    },
    onDragLeave: () => setOver((current) => (current === key ? null : current)),
    onDrop: (event: DragEvent) => drop(event, parentId),
  } : {};

  const branch = (node: TreeNode, depth: number): ReactNode => {
    const children = sorted(nodes.filter((n) => n.parentId === node.id));
    const isSelected = node.id === selected;
    return (
      <Box key={node.id} component="li" sx={{ listStyle: 'none', position: 'relative', pl: depth ? 2.5 : 0, '&::before': depth ? { content: '""', position: 'absolute', left: 8, top: 0, bottom: 0, borderLeft: 1, borderColor: 'divider' } : undefined }}>
        <Paper
          variant="outlined"
          draggable={!!onMove}
          onDragStart={(event) => { event.dataTransfer.setData('text/plain', node.id); setDragging(node.id); }}
          onDragEnd={() => { setDragging(null); setOver(null); }}
          onClick={onSelect && (() => onSelect(node))}
          {...target(node.id, node.id)}
          sx={{
            my: 0.5, px: 1.25, py: 0.75, display: 'flex', alignItems: 'center', gap: 1, cursor: onSelect ? 'pointer' : 'default', maxWidth: 520,
            borderStyle: node.muted ? 'dashed' : 'solid',
            borderColor: isSelected ? tokens.accent : over === node.id ? tokens.violet : 'divider',
            bgcolor: over === node.id ? tokens.violetSoft : 'background.paper',
          }}
        >
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            {/* The button's click reaches the card, which selects. */}
            <Typography
              variant="body2" noWrap color={node.muted ? 'text.secondary' : 'text.primary'}
              {...(onSelect ? { component: ButtonBase, 'aria-pressed': isSelected, sx: { ...NAME, maxWidth: '100%' } } : { component: 'div', sx: NAME })}
            >
              {node.title}
            </Typography>
            {node.subtitle && <Typography variant="caption" color="text.secondary" noWrap component="div">{node.subtitle}</Typography>}
            {extra?.(node)}
          </Box>
          {node.badge && <Chip size="small" label={node.badge} />}
          {onAdd && (
            <IconButton size="small" aria-label={t('Add under {{node}}', { node: node.title })} onClick={(event: MouseEvent) => { event.stopPropagation(); onAdd(node.id); }}>
              <Add fontSize="small" />
            </IconButton>
          )}
        </Paper>
        {children.length > 0 && <Box component="ul" sx={{ m: 0, p: 0 }}>{children.map((c) => branch(c, depth + 1))}</Box>}
      </Box>
    );
  };

  const top = sorted(roots(nodes));
  return (
    <Stack spacing={1}>
      {(onAdd || onMove) && (
        <Box
          {...target('__top', null)}
          sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 0.75, border: 1, borderStyle: 'dashed', borderRadius: 1, borderColor: over === '__top' ? tokens.violet : 'divider', bgcolor: over === '__top' ? tokens.violetSoft : 'transparent' }}
        >
          <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1 }}>{onMove ? t('Drop a card here to move it to the top.') : ''}</Typography>
          {onAdd && <Button size="small" color="inherit" startIcon={<Add />} onClick={() => onAdd(null)}>{t('Add at top')}</Button>}
        </Box>
      )}
      {top.length === 0 ? <Typography variant="body2" color="text.secondary">{empty}</Typography> : (
        <Box component="ul" sx={{ m: 0, p: 0 }}>{top.map((n) => branch(n, 0))}</Box>
      )}
    </Stack>
  );
}
