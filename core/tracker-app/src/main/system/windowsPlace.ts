import type { Fix } from '../machine.ts';
import { reasonOf, type Log } from '../store/log.ts';
import { asFix } from './helper.ts';
import type { Run } from './run.ts';

const SECONDS = 15;

/**
 * Windows' own location service, through the .NET that comes with every Windows. Chromium would ask a service of Google,
 * which needs a key and would tell somebody else where the person is. Prints one line of JSON, or nothing.
 */
const SCRIPT = `
Add-Type -AssemblyName System.Device
$w = New-Object System.Device.Location.GeoCoordinateWatcher([System.Device.Location.GeoPositionAccuracy]::High)
$w.Start()
$end = (Get-Date).AddSeconds(${SECONDS})
while ($w.Status -ne 'Ready' -and $w.Permission -ne 'Denied' -and (Get-Date) -lt $end) { Start-Sleep -Milliseconds 200 }
$l = $w.Position.Location
if (-not $l.IsUnknown) { @{ latitude = $l.Latitude; longitude = $l.Longitude; accuracy = $l.HorizontalAccuracy } | ConvertTo-Json -Compress }
$w.Stop()
`;

export async function windowsPlace(run: Run, log: Log): Promise<Fix | null> {
  try {
    return asFix(JSON.parse((await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], (SECONDS + 10) * 1000)) || 'null'));
  } catch (error) {
    log('place.failed', { reason: reasonOf(error) });
    return null;
  }
}
