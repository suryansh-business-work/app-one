import { useApi } from '@dashapp/platform-ui';
import { Box, Card, Stack, Typography } from '@mui/material';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import { mapsPath } from './api.ts';
import type { MapConfig } from './types.ts';

const CENTER = { lat: 28.6139, lng: 77.209 }; // New Delhi
const HEIGHT = 220;

function LeafletMap({ tileUrl, attribution }: Readonly<{ tileUrl: string; attribution: string }>) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The box is mounted before effects run.
    const map = L.map(ref.current!, { scrollWheelZoom: false }).setView([CENTER.lat, CENTER.lng], 11);
    // The attribution is plain text: Leaflet would otherwise insert it as HTML.
    const text = document.createElement('span');
    text.textContent = attribution;
    L.tileLayer(tileUrl || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: text.innerHTML, maxZoom: 19 }).addTo(map);
    // A circle marker needs no image files.
    L.circleMarker([CENTER.lat, CENTER.lng], { radius: 7, color: '#d10f49', weight: 2, fillOpacity: 0.6 }).addTo(map);
    return () => {
      map.remove();
    };
  }, [tileUrl, attribution]);
  return <Box ref={ref} sx={{ height: HEIGHT, borderRadius: 1, overflow: 'hidden' }} role="img" aria-label="Map preview" />;
}

function staticUrl(map: Exclude<MapConfig, { kind: 'leaflet' }>): string {
  if (map.kind === 'google') {
    const q = new URLSearchParams({ center: `${CENTER.lat},${CENTER.lng}`, zoom: '11', size: '640x220', scale: '2', markers: `color:red|${CENTER.lat},${CENTER.lng}`, key: map.key });
    if (map.mapId) q.set('map_id', map.mapId);
    return `https://maps.googleapis.com/maps/api/staticmap?${q}`;
  }
  const style = (map.style || 'mapbox/streets-v12').replace(/^mapbox:\/\/styles\//, '');
  const pin = `pin-s+d10f49(${CENTER.lng},${CENTER.lat})`;
  return `https://api.mapbox.com/styles/v1/${style}/static/${pin}/${CENTER.lng},${CENTER.lat},10.5,0/640x220@2x?access_token=${encodeURIComponent(map.token)}`;
}

/** What the organization's default map looks like, so a wrong key shows here rather than in another portal. */
export function MapPreview({ org, version }: Readonly<{ org: string; version: number }>) {
  const { data } = useApi<{ map: MapConfig | null }>(`${mapsPath(org)}?v=${version}`);
  const map = data?.map;
  if (!map) return null;
  return (
    <Card variant="outlined" sx={{ p: 1.5 }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', mb: 1 }}>
        <Typography variant="subtitle2">Map preview</Typography>
        <Typography variant="caption" color="text.secondary">
          {map.kind === 'google' ? 'Google Maps' : map.kind === 'mapbox' ? 'Mapbox' : 'Leaflet'} · default map for every portal
        </Typography>
      </Stack>
      {map.kind === 'leaflet' ? (
        <LeafletMap tileUrl={map.tileUrl} attribution={map.attribution} />
      ) : (
        <Box
          component="img"
          src={staticUrl(map)}
          alt="Map preview. If it is blank, check the key's website restrictions and enabled APIs."
          // Referrer-restricted keys need the page origin; the site-wide policy is same-origin.
          referrerPolicy="strict-origin"
          sx={{ display: 'block', width: '100%', height: HEIGHT, objectFit: 'cover', borderRadius: 1, bgcolor: 'action.hover' }}
        />
      )}
    </Card>
  );
}
