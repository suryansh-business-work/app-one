/**
 * The blocks of a design as a tree: choose one, move it with the mouse, its buttons or the keyboard (Alt with the arrow keys),
 * take it out. Every move is said aloud, and the block that moved keeps the focus.
 */
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { BLOCK_NAMES, canMove, dropBlock, holds, isLive, kids, moveBlock, placeOf, remove, rowsOf, type Block, type Spot, type Way } from './blocks.ts';
import { LIVE_FIELDS } from './live.ts';

const KEYS: Record<string, Way> = { ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'in', ArrowLeft: 'out' };
/** Where in a row the pointer is: its upper part, its lower part, or the middle of a box. */
const spotOf = (e: DragEvent, b: Block): Spot => {
  const at = e.currentTarget.getBoundingClientRect();
  const part = (e.clientY - at.top) / at.height;
  if (holds(b) && part > 0.25 && part < 0.75) return 'inside';
  return part < 0.5 ? 'before' : 'after';
};
const LINE: Record<Spot, string> = { before: 'inset 0 2px 0 currentColor', after: 'inset 0 -2px 0 currentColor', inside: 'inset 0 0 0 2px currentColor' };
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function blockSummary(b: Block): string {
  if (isLive(b.type)) {
    const first = LIVE_FIELDS[b.type][0];
    if (!first) return '';
    const value = b.options?.[first.key] ?? first.normal;
    return first.options ? first.options.find(([v]) => v === value)?.[1] ?? '' : String(value ?? 'No link yet');
  }
  switch (b.type) {
    case 'image': return b.alt || b.src || 'No image yet';
    case 'button': return b.text ?? '';
    case 'html': return (b.html ?? '').slice(0, 40);
    case 'component': return b.key || 'Choose a component';
    case 'spacer': return `${b.size ?? 32}px`;
    case 'divider': return '';
    case 'section': case 'column': return count(kids(b).length, 'block');
    case 'columns': return count(kids(b).length, 'column');
    default: return (b.text ?? '').split('\n')[0]!.slice(0, 40);
  }
}

type Props = Readonly<{ blocks: Block[]; selected: string | null; onSelect: (id: string | null) => void; onChange: (blocks: Block[]) => void }>;

export function BlockTree({ blocks, selected, onSelect, onChange }: Props) {
  const base = useId();
  const [said, setSaid] = useState('');
  // The block whose row takes the focus back after it moved to another place in the page.
  const moved = useRef<string | null>(null);
  useEffect(() => {
    if (moved.current) document.getElementById(`${base}${moved.current}`)?.focus();
    moved.current = null;
  }, [base, blocks]);
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; spot: Spot } | null>(null);
  const numbers = new Map(rowsOf(blocks).map((r, i) => [r.block.id, i + 1]));

  const settle = (id: string, next: Block[]) => {
    if (next === blocks) {
      setSaid('It cannot go further that way.');
      return;
    }
    onChange(next);
    setSaid(placeOf(next, id));
  };
  const move = (id: string, way: Way) => settle(id, moveBlock(blocks, id, way));
  const letGo = () => { setHeld(null); setOver(null); };
  const dragging = (b: Block) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => { setHeld(b.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', BLOCK_NAMES[b.type]); },
    onDragEnd: letGo,
    onDragOver: (e: DragEvent) => {
      if (!held) return; // Something from outside the page.
      const spot = spotOf(e, b);
      const fits = dropBlock(blocks, held, b.id, spot) !== blocks;
      if (fits) e.preventDefault();
      setOver(fits ? { id: b.id, spot } : null);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      if (held && over) settle(held, dropBlock(blocks, held, over.id, over.spot));
      letGo();
    },
  });
  const keys = (id: string) => (e: KeyboardEvent) => {
    const way = KEYS[e.key];
    if (!way || !e.altKey) return;
    e.preventDefault();
    moved.current = id;
    move(id, way);
  };
  const take = (b: Block) => {
    onChange(remove(blocks, b.id));
    setSaid(`${BLOCK_NAMES[b.type]} removed`);
    if (rowsOf([b]).some((r) => r.block.id === selected)) onSelect(null);
  };

  const list = (inner: Block[], label: string) => (
    <List dense disablePadding aria-label={label}>
      {inner.map((b) => {
        const n = numbers.get(b.id)!;
        return (
          <Box key={b.id} component="li">
            <Stack direction="row" {...dragging(b)} sx={{ alignItems: 'center', borderRadius: 1, opacity: held === b.id ? 0.5 : 1, boxShadow: over?.id === b.id ? LINE[over.spot] : undefined }}>
              <ListItemButton id={`${base}${b.id}`} selected={b.id === selected} aria-current={b.id === selected || undefined} aria-describedby={`${base}help`} onClick={() => onSelect(b.id)} onKeyDown={keys(b.id)}
                sx={{ borderRadius: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                <ListItemText primary={BLOCK_NAMES[b.type]} secondary={blockSummary(b)} />
              </ListItemButton>
              <IconButton size="small" aria-label={`Move block ${n} up`} disabled={!canMove(blocks, b.id, 'up')} onClick={() => move(b.id, 'up')}>↑</IconButton>
              <IconButton size="small" aria-label={`Move block ${n} down`} disabled={!canMove(blocks, b.id, 'down')} onClick={() => move(b.id, 'down')}>↓</IconButton>
              <IconButton size="small" aria-label={`Remove block ${n}`} onClick={() => take(b)}>×</IconButton>
            </Stack>
            {kids(b).length > 0 && <Box sx={{ ml: 1, pl: 1, borderLeft: 2, borderColor: 'divider' }}>{list(kids(b), `Inside block ${n}`)}</Box>}
          </Box>
        );
      })}
    </List>
  );

  if (!blocks.length) return <Typography variant="body2" color="text.secondary">Nothing here yet. Add a block to start.</Typography>;
  return (
    <>
      {list(blocks, 'Blocks')}
      <Typography id={`${base}help`} variant="caption" color="text.secondary">Drag a block to its place. Alt with ↑ or ↓ moves the chosen block, Alt with → puts it into the box above it, Alt with ← takes it out.</Typography>
      <Box role="status" sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)' }}>{said}</Box>
    </>
  );
}
