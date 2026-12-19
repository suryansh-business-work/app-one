import DashboardCustomize from '@mui/icons-material/DashboardCustomizeOutlined';
import DragIndicator from '@mui/icons-material/DragIndicator';
import ImageIcon from '@mui/icons-material/ImageOutlined';
import MoreVert from '@mui/icons-material/MoreVert';
import OpenInFull from '@mui/icons-material/OpenInFull';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import { useTheme } from '@mui/material/styles';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { msg, t } from '../i18n/texts.ts';
import { useSavedLayout } from '../engine/layouts.ts';
import { ScrollBox } from '../kit/ScrollBox.tsx';
import { notifyError, notifySuccess } from '../feedback/notify.tsx';
import { paletteOf, tokens } from '../theme.ts';
import { downloadPng } from './png.ts';
import {
  CELL_HEIGHT, cellsMoved, compact, forColumns, GRID_COLUMNS, GRID_GAP, isLayout, nudge, placeItem, resolveLayout,
  type LayoutItem, type SizeLimits,
} from './layout.ts';

export type DashboardWidget = SizeLimits & {
  id: string;
  title: string;
  /** Default size in cells (12 columns wide, rows `CELL_HEIGHT` tall). */
  w: number;
  h: number;
  /** Buttons in the widget's header (a period picker, a link). */
  actions?: ReactNode;
  /** Leave out of PNG downloads (a widget that is only controls). */
  noExport?: boolean;
  render: () => ReactNode;
};

type Drag = { id: string; mode: 'move' | 'resize'; startX: number; startY: number; origin: LayoutItem; colWidth: number };

const ARRANGE: ReadonlyArray<{ label: string; change: Partial<Record<'dx' | 'dy' | 'dw' | 'dh', number>> }> = [
  { label: msg('Move up'), change: { dy: -1 } },
  { label: msg('Move down'), change: { dy: 1 } },
  { label: msg('Move left'), change: { dx: -1 } },
  { label: msg('Move right'), change: { dx: 1 } },
  { label: msg('Wider'), change: { dw: 1 } },
  { label: msg('Narrower'), change: { dw: -1 } },
  { label: msg('Taller'), change: { dh: 1 } },
  { label: msg('Shorter'), change: { dh: -1 } },
];

/** Arrow keys on a widget's handle while customising: move, or with Shift resize, by one cell. */
export function keyChange(key: string, shift: boolean): Partial<Record<'dx' | 'dy' | 'dw' | 'dh', number>> | null {
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
  if (!step) return null;
  const [a, b] = step as [number, number];
  return shift ? { dw: a, dh: b } : { dx: a, dy: b };
}

function WidgetCard({ widget, item, editing, onMenu, onPointerDown, onKey, cardRef }: Readonly<{
  widget: DashboardWidget; item: LayoutItem; editing: boolean;
  onMenu: (anchor: HTMLElement) => void;
  onPointerDown: (e: PointerEvent<HTMLElement>, mode: Drag['mode']) => void;
  onKey: (e: KeyboardEvent<HTMLElement>) => void;
  cardRef: (node: HTMLDivElement | null) => void;
}>) {
  return (
    <Paper ref={cardRef} variant="outlined" component="section" aria-label={widget.title} data-widget={widget.id}
      sx={{ gridColumn: `${item.x + 1} / span ${item.w}`, gridRow: `${item.y + 1} / span ${item.h}`, display: 'flex', flexDirection: 'column', minWidth: 0, position: 'relative', overflow: 'hidden', outline: editing ? `1px dashed ${tokens.borderStrong}` : undefined }}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, px: 2, pt: 1, minHeight: 48 }}>
        {editing && (
          <Tooltip title={t('Drag to move; arrow keys move, Shift+arrows resize')}>
            <IconButton size="small" aria-label={t('Move {{widget}}', { widget: widget.title })} onPointerDown={(e) => onPointerDown(e, 'move')} onKeyDown={onKey} sx={{ cursor: 'grab', touchAction: 'none', ml: -0.75 }}>
              <DragIndicator fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        <Typography variant="subtitle2" component="h3" noWrap sx={{ flexGrow: 1 }}>{widget.title}</Typography>
        {!editing && widget.actions}
        {(editing || !widget.noExport) && <IconButton size="small" aria-label={t('{{widget}} options', { widget: widget.title })} onClick={(e) => onMenu(e.currentTarget)}><MoreVert fontSize="small" /></IconButton>}
      </Stack>
      <ScrollBox label={widget.title} sx={{ flexGrow: 1, minHeight: 0, overflow: 'auto', px: 2, pb: 2, pointerEvents: editing ? 'none' : undefined }}>{widget.render()}</ScrollBox>
      {editing && (
        <Box role="presentation" onPointerDown={(e) => onPointerDown(e, 'resize')}
          sx={{ position: 'absolute', right: 0, bottom: 0, width: 24, height: 24, cursor: 'nwse-resize', touchAction: 'none', color: tokens.textMuted, display: 'grid', placeItems: 'center' }}>
          <OpenInFull sx={{ fontSize: 16, transform: 'rotate(90deg)' }} />
        </Box>
      )}
    </Paper>
  );
}

export type DashboardGridProps = Readonly<{
  /** The board id of the saved layout, one per person (`a-z 0-9 . _ -`, such as `crm-home`). */
  dashboardId: string;
  widgets: readonly DashboardWidget[];
  /** Shown before the Customise button. */
  title?: ReactNode;
  toolbar?: ReactNode;
  /** File name of the whole-board PNG. */
  exportName?: string;
  org?: string;
}>;

/**
 * A dashboard each person can arrange: Customise, then drag widgets by their handle, resize from the corner, or use
 * the arrow keys / Arrange menu; Save keeps the layout for that person (Reset returns to the default). Widgets and
 * the whole board download as PNG. Phones show one column, tablets six.
 */
export function DashboardGrid({ dashboardId, widgets, title, toolbar, exportName = t('Dashboard'), org }: DashboardGridProps) {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const tablet = useMediaQuery(theme.breakpoints.down('md'));
  const cols = phone ? 1 : tablet ? 6 : GRID_COLUMNS;
  const pref = useSavedLayout<LayoutItem[]>(dashboardId, { org, validate: isLayout });
  const saved = useMemo(() => resolveLayout(pref.value, widgets), [pref.value, widgets]);
  const [draft, setDraft] = useState<LayoutItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<Drag | null>(null);
  const editing = draft !== null;
  const limitsOf = (id: string) => widgets.find((w) => w.id === id)!;
  const layout = forColumns(draft ?? saved, cols);
  const background = paletteOf(theme).page;

  const save = async () => {
    setBusy(true);
    try {
      await pref.save(compact(draft!));
      setDraft(null);
      notifySuccess(t('Layout saved'));
    } catch (err) {
      notifyError(t('Could not save the layout: {{message}}', { message: (err as Error).message }));
    } finally {
      setBusy(false);
    }
  };
  const reset = async () => {
    setBusy(true);
    try {
      await pref.reset();
      setDraft(null);
      notifySuccess(t('Layout reset to the default'));
    } catch (err) {
      notifyError(t('Could not reset the layout: {{message}}', { message: (err as Error).message }));
    } finally {
      setBusy(false);
    }
  };
  const png = async (node: HTMLElement, name: string) => {
    try {
      await downloadPng(node, name, background);
    } catch (err) {
      notifyError(t('Could not make the image: {{message}}', { message: (err as Error).message }));
    }
  };

  const arrange = (id: string, change: Parameters<typeof nudge>[2]) => setDraft((d) => nudge(d!, id, change, limitsOf(id)));
  const onPointerDown = (id: string) => (e: PointerEvent<HTMLElement>, mode: Drag['mode']) => {
    e.preventDefault();
    const rect = grid.current!.getBoundingClientRect();
    drag.current = { id, mode, startX: e.clientX, startY: e.clientY, origin: draft!.find((i) => i.id === id)!, colWidth: (rect.width + GRID_GAP) / GRID_COLUMNS };
    const move = (ev: globalThis.PointerEvent) => {
      const now = drag.current!;
      const { dx, dy } = cellsMoved(ev.clientX - now.startX, ev.clientY - now.startY, now.colWidth);
      const o = now.origin;
      const next = now.mode === 'move' ? { ...o, x: o.x + dx, y: o.y + dy } : { ...o, w: o.w + dx, h: o.h + dy };
      setDraft((d) => placeItem(d!, next, limitsOf(now.id)));
    };
    const up = () => {
      drag.current = null;
      setDraft((d) => compact(d!));
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const onKey = (id: string) => (e: KeyboardEvent<HTMLElement>) => {
    const change = keyChange(e.key, e.shiftKey);
    if (!change) return;
    e.preventDefault();
    arrange(id, change);
  };

  const menuWidget = menu ? limitsOf(menu.id) : null;
  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 1.5 }}>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>{title}</Box>
        {toolbar}
        {editing ? (
          <>
            <Button color="inherit" onClick={() => void reset()} disabled={busy}>{t('Reset')}</Button>
            <Button color="inherit" onClick={() => setDraft(null)} disabled={busy}>{t('Cancel')}</Button>
            <Button variant="contained" onClick={() => void save()} disabled={busy}>{t('Save layout')}</Button>
          </>
        ) : (
          <>
            <Tooltip title={t('Download the dashboard as PNG')}><IconButton aria-label={t('Download dashboard as PNG')} onClick={() => void png(grid.current!, exportName)}><ImageIcon fontSize="small" /></IconButton></Tooltip>
            {cols === GRID_COLUMNS && <Button color="inherit" startIcon={<DashboardCustomize fontSize="small" />} onClick={() => setDraft(saved)} disabled={pref.loading}>{t('Customise')}</Button>}
          </>
        )}
      </Stack>
      {editing && <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }} role="status">{t('Drag a widget by its handle or use the arrow keys (Shift to resize). Save keeps this layout for you.')}</Typography>}
      <Box ref={grid} data-columns={cols}
        sx={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: `${CELL_HEIGHT}px`, gap: `${GRID_GAP}px`, bgcolor: editing ? tokens.sunken : undefined, borderRadius: 1, p: editing ? 1 : 0 }}>
        {layout.map((item) => {
          const widget = limitsOf(item.id);
          return (
            <WidgetCard key={item.id} widget={widget} item={item} editing={editing}
              cardRef={(node) => { if (node) cards.current.set(item.id, node); else cards.current.delete(item.id); }}
              onMenu={(anchor) => setMenu({ id: item.id, anchor })} onPointerDown={onPointerDown(item.id)} onKey={onKey(item.id)} />
          );
        })}
      </Box>
      <Menu open={Boolean(menu)} anchorEl={menu?.anchor} onClose={() => setMenu(null)}>
        {menuWidget && !menuWidget.noExport && (
          <MenuItem onClick={() => { const node = cards.current.get(menuWidget.id)!; setMenu(null); void png(node, menuWidget.title); }}>{t('Download PNG')}</MenuItem>
        )}
        {menuWidget && editing && <Divider />}
        {menuWidget && editing && ARRANGE.map((a) => (
          <MenuItem key={a.label} onClick={() => arrange(menuWidget.id, a.change)}>{a.label}</MenuItem>
        ))}
      </Menu>
    </Box>
  );
}
