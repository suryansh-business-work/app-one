/**
 * A horizontal bar chart of counts per category (long category names, such as quality classifications, read better
 * as rows than as columns). Same card, takeaway line, empty state and "Table" alternative as the platform charts.
 * Built here because `@dashapp/platform-ui`'s `TrendChart` has no horizontal option; drawn with plain MUI boxes in
 * the theme's accent, so it follows light and dark mode without a chart library.
 */
import { ScrollBox } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';

export type BarRow = Readonly<{ label: string; count: number }>;

type Props = Readonly<{
  title: string;
  description?: string;
  rows: readonly BarRow[];
  /** The series name, shown in the table header and read with each bar. */
  seriesLabel: string;
  /** The category column's header in the table view. */
  categoryLabel?: string;
  /** What the chart shows, with its numbers, for screen readers and as the takeaway line. */
  summary: string;
  emptyText: string;
}>;

export function HorizontalBarChart({ title, description = '', rows, seriesLabel, categoryLabel = 'Category', summary, emptyText }: Props) {
  const [asTable, setAsTable] = useState(false);
  const empty = rows.every((row) => row.count === 0);
  const max = Math.max(1, ...rows.map((row) => row.count));

  return (
    <Card sx={{ height: '100%', minWidth: 0 }}>
      <CardContent>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="h3">{title}</Typography>
            {description && <Typography variant="caption" component="p">{description}</Typography>}
          </Box>
          {!empty && <Button size="small" color="inherit" onClick={() => setAsTable(!asTable)}>{asTable ? 'Chart' : 'Table'}</Button>}
        </Stack>
        {empty ? (
          <Typography variant="body2" sx={{ color: 'text.secondary', py: 3 }}>{emptyText}</Typography>
        ) : asTable ? (
          <ScrollBox label={title}>
            <Table stickyHeader aria-label={title}>
              <TableHead>
                <TableRow>
                  <TableCell>{categoryLabel}</TableCell>
                  <TableCell align="right">{seriesLabel}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.label}>
                    <TableCell>{row.label}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{row.count}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        ) : (
          <Box role="img" aria-label={summary} data-testid="horizontal-bar-chart" sx={{ mt: 1.5, display: 'grid', gridTemplateColumns: 'minmax(0, max-content) minmax(0, 1fr) auto', columnGap: 1.5, rowGap: 1, alignItems: 'center' }}>
            {rows.map((row) => (
              <Box key={row.label} sx={{ display: 'contents' }}>
                <Typography variant="body2" color="text.secondary" noWrap sx={{ maxWidth: 160 }}>{row.label}</Typography>
                <Box sx={{ height: 20, bgcolor: 'action.hover', borderRadius: 1, overflow: 'hidden' }}>
                  <Box data-bar={row.label} sx={{ height: '100%', width: `${(row.count / max) * 100}%`, bgcolor: 'primary.main', borderRadius: 1, maxWidth: '100%' }} />
                </Box>
                <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{row.count}</Typography>
              </Box>
            ))}
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
