import Close from '@mui/icons-material/Close';
import CropSquare from '@mui/icons-material/CropSquare';
import DragIndicator from '@mui/icons-material/DragIndicator';
import FilterNone from '@mui/icons-material/FilterNone';
import Minimize from '@mui/icons-material/Minimize';
import OpenInFull from '@mui/icons-material/OpenInFull';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { t } from '../i18n/texts.ts';
import { tokens } from '../theme.ts';

export type FrameMode = 'normal' | 'minimized' | 'maximized';
export type FrameRect = { x: number; y: number; w: number; h: number };

/** Window geometry limits, in CSS pixels. */
export const FRAME = { gutter: 16, minW: 300, minH: 240, step: 24 } as const;

/** Keeps the whole window on screen, never smaller than the minimum (or the screen, on a phone). */
export function clampRect(rect: FrameRect, vw: number, vh: number): FrameRect {
  const maxW = Math.max(vw - FRAME.gutter * 2, 0);
  const maxH = Math.max(vh - FRAME.gutter * 2, 0);
  const w = Math.min(Math.max(rect.w, Math.min(FRAME.minW, maxW)), maxW);
  const h = Math.min(Math.max(rect.h, Math.min(FRAME.minH, maxH)), maxH);
  const x = Math.min(Math.max(rect.x, FRAME.gutter), Math.max(FRAME.gutter, vw - w - FRAME.gutter));
  const y = Math.min(Math.max(rect.y, FRAME.gutter), Math.max(FRAME.gutter, vh - h - FRAME.gutter));
  return { x, y, w, h };
}

/** Bottom-right, like a mail compose or chat window. */
export function initialRect(vw: number, vh: number, w: number, h: number): FrameRect {
  const width = Math.min(w, vw - FRAME.gutter * 2);
  const height = Math.min(h, vh - FRAME.gutter * 2);
  return clampRect({ x: vw - width - FRAME.gutter, y: vh - height - FRAME.gutter, w: width, h: height }, vw, vh);
}

type Gesture = { kind: 'move' | 'resize'; px: number; py: number; start: FrameRect };
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const viewport = () => ({ vw: window.innerWidth, vh: window.innerHeight });

/**
 * The geometry of a floating window: dragged by its title bar, resized from its corner, minimised to a bar,
 * maximised to the viewport and restored to the size and place it had. Arrow keys on the move handle move it
 * (Shift+arrows resize), so it never depends on dragging. It stays on screen when the browser window shrinks.
 */
export function useFloatingFrame(size: { w: number; h: number } = { w: 440, h: 560 }) {
  const [rect, setRect] = useState<FrameRect>(() => initialRect(viewport().vw, viewport().vh, size.w, size.h));
  const [mode, setMode] = useState<FrameMode>('normal');
  const beforeMinimize = useRef<FrameMode>('normal');
  const gesture = useRef<Gesture | null>(null);

  const apply = useCallback((next: FrameRect) => {
    const { vw, vh } = viewport();
    setRect(clampRect(next, vw, vh));
  }, []);

  useEffect(() => {
    const move = (e: globalThis.PointerEvent) => {
      const g = gesture.current;
      if (!g) return;
      const dx = e.clientX - g.px;
      const dy = e.clientY - g.py;
      apply(g.kind === 'move' ? { ...g.start, x: g.start.x + dx, y: g.start.y + dy } : { ...g.start, w: g.start.w + dx, h: g.start.h + dy });
    };
    const up = () => { gesture.current = null; };
    const refit = () => setRect((current) => clampRect(current, viewport().vw, viewport().vh));
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('resize', refit);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('resize', refit);
    };
  }, [apply]);

  const begin = (kind: Gesture['kind']) => (e: PointerEvent) => {
    if (mode === 'maximized' || (kind === 'move' && (e.target as HTMLElement).closest('button:not([data-move-handle])'))) return;
    e.preventDefault();
    gesture.current = { kind, px: e.clientX, py: e.clientY, start: rect };
  };

  const onMoveKey = (e: KeyboardEvent) => {
    const arrow = ARROWS[e.key];
    if (!arrow || mode === 'maximized') return;
    e.preventDefault();
    const [dx, dy] = arrow.map((v) => v * FRAME.step) as [number, number];
    apply(e.shiftKey && mode === 'normal' ? { ...rect, w: rect.w + dx, h: rect.h + dy } : { ...rect, x: rect.x + dx, y: rect.y + dy });
  };

  const toggleMinimize = () => {
    if (mode === 'minimized') { setMode(beforeMinimize.current); return; }
    beforeMinimize.current = mode;
    setMode('minimized');
  };
  const toggleMaximize = () => setMode((current) => (current === 'maximized' ? 'normal' : 'maximized'));

  return { rect, mode, setMode, onTitlePointerDown: begin('move'), onResizePointerDown: begin('resize'), onMoveKey, toggleMinimize, toggleMaximize };
}

export type FloatingWindowProps = Readonly<{
  title: string;
  icon?: ReactNode;
  /** Asked to close: the owner decides (for example, confirm while a call is live). */
  onClose: () => void;
  /** What the minimised bar keeps on show (a call's clock and End button); default the title only. */
  minimized?: ReactNode;
  /** Starting size (default 440 × 560). */
  width?: number;
  height?: number;
  /** Buttons in the title bar before Minimise. */
  titleActions?: ReactNode;
  children: ReactNode;
}>;

/**
 * A floating, non-modal window (mail compose, a call): drag it by its title bar, resize from the corner, minimise,
 * maximise and restore, close. The page behind stays usable. Its content stays mounted while minimised or maximised,
 * so nothing typed is lost.
 */
export function FloatingWindow({ title, icon, onClose, minimized, width = 440, height = 560, titleActions, children }: FloatingWindowProps) {
  const titleId = useId();
  const hintId = useId();
  const frame = useFloatingFrame({ w: width, h: height });
  const { mode, rect } = frame;
  const isMin = mode === 'minimized';
  const isMax = mode === 'maximized';
  const placement = isMax
    ? { inset: FRAME.gutter }
    : isMin
      ? { left: rect.x, top: Math.max(FRAME.gutter, rect.y + rect.h - 52), width: Math.min(rect.w, 360) }
      : { left: rect.x, top: rect.y, width: rect.w, height: rect.h };

  return (
    <Paper
      role="dialog"
      aria-modal={false}
      aria-labelledby={titleId}
      data-mode={mode}
      elevation={8}
      sx={{ position: 'fixed', zIndex: (theme) => theme.zIndex.modal - 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', border: 1, borderColor: 'divider', boxShadow: '0 12px 40px rgb(0 0 0 / 0.22)', ...placement }}
    >
      <Stack
        direction="row"
        spacing={0.5}
        onPointerDown={frame.onTitlePointerDown}
        onDoubleClick={frame.toggleMaximize}
        sx={{ alignItems: 'center', px: 1, py: 0.5, bgcolor: tokens.button, color: tokens.onButton, cursor: isMax ? 'default' : 'move', userSelect: 'none', touchAction: 'none', flexShrink: 0 }}
      >
        {!isMax && (
          <Tooltip title={t('Move window (arrow keys; Shift+arrows resize)')}>
            <IconButton data-move-handle aria-label={t('Move window')} aria-describedby={hintId} onKeyDown={frame.onMoveKey} sx={{ color: 'inherit', cursor: 'move' }}>
              <DragIndicator fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        <Box id={hintId} sx={{ display: 'none' }}>{t('Use the arrow keys to move the window, and Shift with the arrow keys to resize it.')}</Box>
        {icon}
        <Typography id={titleId} component="h2" variant="subtitle2" noWrap sx={{ flex: 1, minWidth: 0, fontWeight: 700 }}>{title}</Typography>
        {titleActions}
        <Tooltip title={isMin ? t('Restore') : t('Minimise')}>
          <IconButton aria-label={isMin ? t('Restore') : t('Minimise')} onClick={frame.toggleMinimize} sx={{ color: 'inherit' }}>
            {isMin ? <OpenInFull fontSize="small" /> : <Minimize fontSize="small" />}
          </IconButton>
        </Tooltip>
        {!isMin && (
          <Tooltip title={isMax ? t('Restore') : t('Maximise')}>
            <IconButton aria-label={isMax ? t('Restore size') : t('Maximise')} onClick={frame.toggleMaximize} sx={{ color: 'inherit' }}>
              {isMax ? <FilterNone fontSize="small" /> : <CropSquare fontSize="small" />}
            </IconButton>
          </Tooltip>
        )}
        <Tooltip title={t('Close')}>
          <IconButton aria-label={t('Close')} onClick={onClose} sx={{ color: 'inherit' }}><Close fontSize="small" /></IconButton>
        </Tooltip>
      </Stack>
      {isMin && minimized && <Box sx={{ px: 1.5, py: 0.75 }}>{minimized}</Box>}
      <Box hidden={isMin} sx={{ p: 1.5, overflowY: 'auto', flex: 1, minHeight: 0, display: isMin ? 'none' : 'block' }}>{children}</Box>
      {mode === 'normal' && (
        <Box
          aria-hidden
          onPointerDown={frame.onResizePointerDown}
          sx={{ position: 'absolute', right: 0, bottom: 0, width: 16, height: 16, cursor: 'nwse-resize', touchAction: 'none', borderRight: 2, borderBottom: 2, borderColor: 'divider' }}
        />
      )}
    </Paper>
  );
}
