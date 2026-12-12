// Refreshes src/data/rates.json, the exchange rates behind the currency picker on /pricing.
// Run `npm run rates` and commit the result. The page never fetches rates itself (the CSP allows only
// same-origin requests), so the snapshot date is shown next to the picker.
// Source: ExchangeRate-API open access endpoint (no key; attribution required, see the page).
import { writeFile } from 'node:fs/promises';

const res = await fetch('https://open.er-api.com/v6/latest/USD');
if (!res.ok) throw new Error(`rates: HTTP ${res.status}`);
const body = await res.json();
if (body.result !== 'success') throw new Error(`rates: ${body['error-type'] ?? 'unknown error'}`);

// Only currencies the browser can format, with an English name.
const supported = new Set(Intl.supportedValuesOf('currency'));
const names = new Intl.DisplayNames(['en'], { type: 'currency' });
const rates = Object.fromEntries(
  Object.entries(body.rates)
    .filter(([code, rate]) => supported.has(code) && typeof rate === 'number' && rate > 0 && names.of(code) !== code)
    .sort(([a], [b]) => a.localeCompare(b)),
);
const date = new Date(body.time_last_update_unix * 1000).toISOString().slice(0, 10);
const out = { base: 'USD', date, source: 'https://www.exchangerate-api.com', rates };
await writeFile(new URL('../src/data/rates.json', import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
console.log(`rates: ${Object.keys(rates).length} currencies, ${date}`);
