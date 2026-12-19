import { tokens, type Tone } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import CenterFocusStrong from '@mui/icons-material/CenterFocusStrong';
import Close from '@mui/icons-material/Close';
import Remove from '@mui/icons-material/Remove';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { Catalog, Drawing, Edge, Step } from './api.ts';
import { bounds, curve, exitsOf, GRID, HEAD, heightOf, inletOf, kindOf, nameOf, outletOf, ROW, WIDTH, type Point } from './graph.ts';
import { KindIcon } from './common.tsx';

const COLOURS: Record<string, string> = {
  Start: tokens.success, Portals: tokens.violet, AI: tokens.accent, Logic: tokens.warning, Data: tokens.textSecondary, People: tokens.focus,
};
const TONES: Record<Tone, string> = { neutral: tokens.borderStrong, good: tokens.success, warn: tokens.warning, bad: tokens.error, info: tokens.violet };
const LOW = 0.3;
const HIGH = 2;
const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -GRID, y: 0 }, ArrowRight: { x: GRID, y: 0 }, ArrowUp: { x: 0, y: -GRID }, ArrowDown: { x: 0, y: GRID },
};

export type Mark = { tone: Tone; note: string };
type View = Point & { z: number };
type Drag = { id: string | null; from: Point; base: Point; now: Point };
type Link = { from: string; exit: string; to: Point };

type Props = Readonly<{
  drawing: Drawing;
  catalog: Catalog;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** A colour and a line of text per step: its problems, its figures, or how it went in a run. */
  marks?: Record<string, Mark>;
  /** Without these the drawing can only be looked at. */
  edit?: {
    edge: Edge | null;
    onEdge: (edge: Edge | null) => void;
    onMove: (id: string, x: number, y: number) => void;
    onConnect: (edge: Edge) => void;
    onCut: (edge: Edge) => void;
  };
  height?: number;
  children?: ReactNode;
}>;

/**
 * The drawing of a workflow: drag steps, drag (or press, then press a step) from an exit to connect, drag the
 * background to look around, Ctrl + wheel to zoom. Arrow keys move the focused step.
 */
export function Canvas({ drawing, catalog, selected, onSelect, marks = {}, edit, height = 560, children }: Props) {
  const surface = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, z: 1 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [link, setLink] = useState<Link | null>(null);
  /** The background was dragged, so letting go of it is no press. */
  const panned = useRef(false);

  /** Puts the drawing in sight: all of it, or at the size a finger can press when it opens (a phone shows its start). */
  const fit = (least: number) => {
    const { clientWidth, clientHeight } = surface.current!;
    const b = bounds(drawing, catalog);
    const z = Math.min(1, Math.max(least, Math.min((clientWidth - 48) / b.width, (clientHeight - 48) / b.height)));
    setView({ z, x: Math.max(24, (clientWidth - b.width * z) / 2) - b.x * z, y: 24 - b.y * z });
  };
  const zoom = (by: number, at?: Point) => setView((v) => {
    const z = Math.min(HIGH, Math.max(LOW, v.z * by));
    const p = at ?? { x: surface.current!.clientWidth / 2, y: height / 2 };
    return { z, x: p.x - ((p.x - v.x) * z) / v.z, y: p.y - ((p.y - v.y) * z) / v.z };
  });
  const fitOnce = useRef(fit);
  useLayoutEffect(() => fitOnce.current(edit ? 1 : 0.75), []);

  const editable = Boolean(edit);
  useEffect(() => {
    const el = surface.current!;
    // React's own wheel listener is passive, so it could not keep the page from scrolling or zooming.
    const onWheel = (e: WheelEvent) => {
      const close = e.ctrlKey || e.metaKey;
      // A drawing to look at leaves the wheel to the page.
      if (!close && !editable) return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      if (close) zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1, { x: e.clientX - box.left, y: e.clientY - box.top });
      else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [editable]);

  const pointAt = (e: PointerEvent): Point => {
    const box = surface.current!.getBoundingClientRect();
    return { x: (e.clientX - box.left - view.x) / view.z, y: (e.clientY - box.top - view.y) / view.z };
  };
  const grab = (e: PointerEvent, id: string | null, base: Point) => {
    e.stopPropagation();
    const from = { x: e.clientX, y: e.clientY };
    panned.current = false;
    setDrag({ id, from, base, now: base });
  };
  const onPointerMove = (e: PointerEvent) => {
    if (link) setLink({ ...link, to: pointAt(e) });
    if (!drag) return;
    const by = { x: e.clientX - drag.from.x, y: e.clientY - drag.from.y };
    if (drag.id === null) {
      panned.current = true;
      setView({ ...view, x: drag.base.x + by.x, y: drag.base.y + by.y });
    } else setDrag({ ...drag, now: { x: drag.base.x + by.x / view.z, y: drag.base.y + by.y / view.z } });
  };
  const drop = () => {
    if (drag && drag.id !== null && drag.now !== drag.base) edit!.onMove(drag.id, drag.now.x, drag.now.y);
    setDrag(null);
  };

  const choose = (id: string) => {
    if (link) edit!.onConnect({ from: link.from, exit: link.exit, to: id });
    else onSelect(id);
    setLink(null);
  };
  const onStepKey = (e: KeyboardEvent, step: Step) => {
    const by = ARROWS[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    edit?.onMove(step.id, step.x + by.x, step.y + by.y);
  };

  const placed = drawing.nodes.map((n) => (drag?.id === n.id ? { ...n, ...drag.now } : n));
  const stepOf = (id: string) => placed.find((n) => n.id === id);
  const lines = drawing.edges.flatMap((edge) => {
    const [a, b] = [stepOf(edge.from), stepOf(edge.to)];
    const index = a ? exitsOf(catalog, a).findIndex((e) => e.key === edge.exit) : -1;
    // An exit that is gone still shows its line, from the step's head, so it can be removed.
    return a && b ? [{ edge, start: index < 0 ? outletOf(a, -1) : outletOf(a, index), end: inletOf(b), lost: index < 0 }] : [];
  });
  const chosen = lines.find((l) => l.edge === edit?.edge);
  const linked = link && stepOf(link.from);

  return (
    <Box sx={{ position: 'relative', border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden', bgcolor: tokens.raised }}>
      <Box
        ref={surface}
        role="group"
        aria-label="Drawing"
        onPointerDown={(e) => grab(e, null, view)}
        onPointerMove={onPointerMove}
        onPointerUp={drop}
        onPointerLeave={drop}
        onClick={(e) => {
          if (e.target !== e.currentTarget || panned.current) return;
          setLink(null);
          edit?.onEdge(null);
          onSelect(null);
        }}
        onKeyDown={(e) => { if (e.key === 'Escape') setLink(null); }}
        sx={{
          position: 'relative', height, overflow: 'hidden', touchAction: 'none', cursor: link ? 'crosshair' : 'grab',
          backgroundImage: `radial-gradient(${tokens.border} 1px, transparent 1px)`, backgroundSize: `${20 * view.z}px ${20 * view.z}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
      >
        <Box sx={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, transformOrigin: '0 0', transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
          <svg width={1} height={1} style={{ position: 'absolute', overflow: 'visible' }} aria-hidden="true">
            {lines.map(({ edge, start, end, lost }) => (
              <g key={`${edge.from}.${edge.exit}>${edge.to}`} data-edge={`${edge.from}.${edge.exit}>${edge.to}`} onClick={() => edit?.onEdge(edge)}>
                <path d={curve(start, end)} fill="none" stroke={edge === edit?.edge ? tokens.accent : lost ? tokens.error : tokens.borderStrong} strokeWidth={2} />
                <path d={curve(start, end)} fill="none" stroke="transparent" strokeWidth={14} style={{ cursor: edit ? 'pointer' : 'inherit' }} />
              </g>
            ))}
            {linked && <path d={curve(outletOf(linked, exitsOf(catalog, linked).findIndex((e) => e.key === link.exit)), link.to)} fill="none" stroke={tokens.accent} strokeWidth={2} strokeDasharray="6 4" />}
          </svg>
          {placed.map((step) => {
            const exits = exitsOf(catalog, step);
            const mark = marks[step.id];
            const name = nameOf(catalog, step);
            const note = mark?.note ?? kindOf(catalog, step.kind)?.label;
            const active = step.id === selected;
            return (
              <Box
                key={step.id}
                sx={{
                  position: 'absolute', left: step.x, top: step.y, width: WIDTH, height: heightOf(exits), bgcolor: tokens.card, borderRadius: 1, border: 1,
                  borderColor: active ? tokens.accent : mark ? TONES[mark.tone] : tokens.border, outline: active ? `2px solid ${tokens.accentSoft}` : 'none',
                }}
              >
                <ButtonBase
                  aria-pressed={active}
                  onPointerDown={(e) => (edit && !link ? grab(e, step.id, { x: step.x, y: step.y }) : e.stopPropagation())}
                  onPointerUp={() => { if (link) choose(step.id); }}
                  onClick={() => choose(step.id)}
                  onKeyDown={(e) => onStepKey(e, step)}
                  sx={{ width: '100%', height: HEAD - 1, justifyContent: 'flex-start', textAlign: 'left', px: 1, gap: 1, borderRadius: 1, cursor: edit ? 'grab' : 'pointer' }}
                >
                  <Box sx={{ display: 'flex', color: COLOURS[kindOf(catalog, step.kind)?.group ?? ''] ?? tokens.textMuted }}><KindIcon kind={step.kind} /></Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.25 }} noWrap>{name}</Typography>
                    <Typography variant="caption" component="div" noWrap sx={{ lineHeight: 1.25, color: mark ? TONES[mark.tone] : tokens.textMuted }}>{note}</Typography>
                  </Box>
                </ButtonBase>
                {exits.map((exit) => {
                  const start = { from: step.id, exit: exit.key, to: { x: step.x + WIDTH + 40, y: step.y } };
                  const row = { height: ROW, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 0.75, width: '100%', pr: 0.5 };
                  const inside = (
                    <>
                      <Typography variant="caption" color="text.secondary" noWrap>{exit.label}</Typography>
                      <Box sx={{ width: 9, height: 9, borderRadius: '50%', border: 2, borderColor: tokens.borderStrong, mr: '-9px', bgcolor: tokens.card, flexShrink: 0 }} />
                    </>
                  );
                  return edit ? (
                    <ButtonBase
                      key={exit.key}
                      aria-label={`Connect "${exit.label}" of ${name}`}
                      onPointerDown={(e) => { e.stopPropagation(); setLink(start); }}
                      onClick={() => setLink(start)}
                      sx={{ ...row, cursor: 'crosshair' }}
                    >
                      {inside}
                    </ButtonBase>
                  ) : <Box key={exit.key} sx={row}>{inside}</Box>;
                })}
              </Box>
            );
          })}
          {chosen && (
            <IconButton
              aria-label="Remove the connection"
              size="small"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => edit!.onCut(chosen.edge)}
              sx={{ position: 'absolute', left: (chosen.start.x + chosen.end.x) / 2 - 14, top: (chosen.start.y + chosen.end.y) / 2 - 14, bgcolor: tokens.card, border: 1, borderColor: tokens.accent, '&:hover': { bgcolor: tokens.card } }}
            >
              <Close sx={{ fontSize: 16 }} />
            </IconButton>
          )}
        </Box>
      </Box>
      <Stack direction="row" sx={{ position: 'absolute', right: 8, bottom: 8, bgcolor: tokens.card, border: 1, borderColor: 'divider', borderRadius: 1, alignItems: 'center' }}>
        <IconButton size="small" aria-label="Zoom out" onClick={() => zoom(1 / 1.2)}><Remove fontSize="small" /></IconButton>
        <Typography variant="caption" aria-live="polite" sx={{ minWidth: 38, textAlign: 'center' }}>{`${Math.round(view.z * 100)}%`}</Typography>
        <IconButton size="small" aria-label="Zoom in" onClick={() => zoom(1.2)}><Add fontSize="small" /></IconButton>
        <IconButton size="small" aria-label="Show everything" onClick={() => fit(LOW)}><CenterFocusStrong fontSize="small" /></IconButton>
      </Stack>
      {link && <Typography variant="caption" sx={{ position: 'absolute', left: 8, bottom: 8, bgcolor: tokens.card, border: 1, borderColor: 'divider', borderRadius: 1, px: 1, py: 0.5 }}>Press the step it leads to. Escape cancels.</Typography>}
      {children}
    </Box>
  );
}
