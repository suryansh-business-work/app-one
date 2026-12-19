import { DashboardGrid, type DashboardWidget } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import type { Board, Compare } from './api.ts';
import { TileBehind } from './Behind.tsx';
import { flat } from './Figure.tsx';
import { BreakdownChart, RankedTable, TileBody, TrendCard } from './Shared.tsx';

type Props = Readonly<{
  /** The page, such as `growth`: each person's arrangement of it is kept under this name. */
  page: string;
  title: string;
  board: Board;
  compare?: Compare;
  /** The period as it is sent to the server, to take a figure of it apart. */
  query: string;
  onTarget?: () => void;
}>;

/** A ready dashboard as frames each person arranges for themselves and saves as an image, one by one or all together. */
export function BoardFrames({ page, title, board, compare, query, onTarget }: Props) {
  const table = board.table;
  const widgets: DashboardWidget[] = [
    ...board.tiles.map((tile) => ({
      id: `tile-${tile.key}`, title: tile.label, w: 3, h: 2, minW: 2, minH: 2,
      render: () => (
        <>
          <TileBody tile={tile} compare={compare} onTarget={onTarget} />
          <TileBehind tile={tile} query={query} />
        </>
      ),
    })),
    ...board.trends.map((t) => ({ id: `trend-${t.key}`, title: t.title, w: 6, h: 4, minW: 3, minH: 3, render: () => <Box sx={flat}><TrendCard trend={t} /></Box> })),
    ...board.breakdowns.map((b) => ({ id: `parts-${b.key}`, title: b.title, w: 6, h: 4, minW: 3, minH: 3, render: () => <Box sx={flat}><BreakdownChart breakdown={b} /></Box> })),
    ...(table?.rows.length ? [{ id: 'table', title: table.title, w: 12, h: 4, minW: 4, minH: 2, render: () => <RankedTable table={table} /> }] : []),
  ];
  return <DashboardGrid dashboardId={`analytics-${page}`} exportName={title} widgets={widgets} />;
}
