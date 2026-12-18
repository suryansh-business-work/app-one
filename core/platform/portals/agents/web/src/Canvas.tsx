/** The shared flow editor with zoom and a full-screen view. */
import Fullscreen from '@mui/icons-material/Fullscreen';
import FullscreenExit from '@mui/icons-material/FullscreenExit';
import ZoomIn from '@mui/icons-material/ZoomIn';
import ZoomOut from '@mui/icons-material/ZoomOut';
import { FlowEditor, type FlowGraph, type FlowIssue } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import { useEffect, useRef, useState } from 'react';
import { exitsOf, Inspector, KINDS, summaryOf, variablesOf } from './flowKinds.tsx';

const ZOOMS = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.5];

type Props = Readonly<{ graph: FlowGraph; issues: FlowIssue[]; onChange: (graph: FlowGraph) => void; readOnly: boolean }>;

/**
 * Where a dragged step really goes: the editor counts the pointer's way in screen pixels, which are more or fewer of
 * the canvas's own while it is zoomed. `from` is the graph when the pointer went down.
 */
export function unzoom(from: FlowGraph, to: FlowGraph, zoom: number): FlowGraph {
  const way = (was: number, now: number) => Math.max(0, Math.round(was + (now - was) / zoom));
  return {
    ...to,
    nodes: to.nodes.map((n) => {
      const was = from.nodes.find((f) => f.id === n.id);
      return was && (was.x !== n.x || was.y !== n.y) ? { ...n, x: way(was.x, n.x), y: way(was.y, n.y) } : n;
    }),
  };
}

export function Canvas({ graph, issues, onChange, readOnly }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [full, setFull] = useState(false);
  /** The graph when a drag started; null while no pointer is down. */
  const drag = useRef<FlowGraph | null>(null);
  const variables = variablesOf(graph.nodes);
  const at = ZOOMS.indexOf(zoom);

  useEffect(() => {
    if (!full) return undefined;
    const leave = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setFull(false); };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [full]);

  return (
    <Box
      role="group" aria-label="Steps of the bot"
      onPointerDownCapture={() => { drag.current = graph; }}
      onPointerUpCapture={() => { drag.current = null; }}
      onKeyDownCapture={() => { drag.current = null; }}
      sx={{
        ...(full && { position: 'fixed', inset: 0, zIndex: 'appBar', bgcolor: 'background.default', p: 2, overflow: 'auto' }),
        '& [role="application"]': { zoom },
        ...(full && { '& :has(> [role="application"])': { maxHeight: 'calc(100vh - 170px)', minHeight: 'calc(100vh - 170px)' } }),
      }}
    >
      <Stack direction="row" sx={{ justifyContent: 'flex-end', alignItems: 'center', gap: 0.5, mb: 1 }}>
        <IconButton size="small" aria-label="Zoom out" disabled={at === 0} onClick={() => setZoom(ZOOMS[at - 1]!)}><ZoomOut fontSize="small" /></IconButton>
        <Button size="small" color="inherit" aria-label="Back to 100%" onClick={() => setZoom(1)}>{`${Math.round(zoom * 100)}%`}</Button>
        <IconButton size="small" aria-label="Zoom in" disabled={at === ZOOMS.length - 1} onClick={() => setZoom(ZOOMS[at + 1]!)}><ZoomIn fontSize="small" /></IconButton>
        <Tooltip title={full ? 'Leave full screen (Escape)' : 'Full screen'}>
          <IconButton size="small" aria-label={full ? 'Leave full screen' : 'Full screen'} onClick={() => setFull(!full)}>
            {full ? <FullscreenExit fontSize="small" /> : <Fullscreen fontSize="small" />}
          </IconButton>
        </Tooltip>
      </Stack>
      <FlowEditor
        graph={graph} kinds={KINDS} exitsOf={exitsOf} summaryOf={summaryOf} issues={issues} readOnly={readOnly}
        selected={selected} onSelect={setSelected}
        onChange={readOnly ? undefined : (next) => onChange(drag.current ? unzoom(drag.current, next, zoom) : next)}
        inspector={(node, update) => <Inspector node={node} variables={variables} update={update} readOnly={readOnly} />}
      />
    </Box>
  );
}
