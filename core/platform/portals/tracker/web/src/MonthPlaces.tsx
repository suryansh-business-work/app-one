/** Where somebody was while they tracked, day by day. A map opens in a new tab: no map service learns of it before that. */
import { Empty, formatDate, PanelSection, t, useApi, usePortal } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { api, type Place } from './api.ts';
import { Loaded } from './common.tsx';
import { Places } from './DayView.tsx';

export function MonthPlaces({ query }: Readonly<{ query: Record<string, string> }>) {
  const { org } = usePortal();
  const state = useApi<{ places: Place[]; timeZone: string }>(api(org.slug, 'places', query));
  return (
    <Loaded state={state}>{({ places, timeZone }) => {
      if (places.length === 0) return <Empty>{t('No places were recorded.')}</Empty>;
      const days = [...new Set(places.map((p) => p.day))].reverse();
      return (
        <Stack>
          {days.map((day) => <PanelSection key={day} title={formatDate(day)}><Places places={places.filter((p) => p.day === day)} zone={timeZone} /></PanelSection>)}
          <Typography variant="caption" color="text.secondary" sx={{ mt: 2 }}>{t('Times are in {{zone}}.', { zone: timeZone })}</Typography>
        </Stack>
      );
    }}</Loaded>
  );
}
