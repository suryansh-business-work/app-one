/** Files with translations: what the portal exports, read back (CSV, Excel or JSON). */
import { orgApi, t, type Translated } from '@dashapp/platform-ui';
import { explain, importTexts, type ImportResult, type ImportRow } from './api.ts';

type Sheet = { headers: string[]; rows: string[][]; truncated: boolean };
/** A row to save, with its line in the file. */
export type FileRow = ImportRow & { line: number };
export type TextFile = { rows: FileRow[]; truncated: boolean };

const FORMS = ['zero', 'one', 'two', 'few', 'many'];
/** A table marks words that start like a formula with a quote; here they are words again. */
const plain = (cell: string): string => cell.replace(/^'(?=[=+\-@])/, '');

/** The rows of a table that hold a translation. It needs a column `translation`, and `id` or `english`. */
export function sheetRows(sheet: Sheet): TextFile {
  const heads = sheet.headers.map((h) => h.trim().toLowerCase());
  const at = (name: string) => heads.indexOf(name);
  if (at('translation') < 0 || (at('id') < 0 && at('english') < 0)) {
    throw new Error(t('The file needs a column “translation” and a column “id” or “english”. Export the texts to get one.'));
  }
  const rows = sheet.rows.flatMap((cells, i) => {
    const cell = (name: string) => plain(cells[at(name)] ?? '').trim();
    const other = cell('translation');
    if (!other) return [];
    const forms = Object.fromEntries(FORMS.map((f) => [f, cell(f)] as const).filter(([, v]) => v));
    const value: Translated = Object.keys(forms).length > 0 ? { ...forms, other } : other;
    return [{ id: cell('id'), english: cell('english'), value, line: i + 2 }];
  });
  return { rows, truncated: sheet.truncated };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The rows of a JSON file: the portal's own export (`{ texts: [...] }`), or simply `{ "Save": "सहेजें" }`. */
export function jsonRows(json: string): TextFile {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error(t('This is not a JSON file.'));
  }
  if (!isObject(data)) throw new Error(t('The file needs English texts with their translations.'));
  const all: unknown[] = Array.isArray(data.texts) ? data.texts : Object.entries(data).map(([english, value]) => ({ english, value }));
  const rows = all.flatMap((row, i) => {
    if (!isObject(row) || !(isObject(row.value) || text(row.value).trim())) return [];
    return [{ id: text(row.id), english: text(row.english), value: row.value as Translated, line: i + 1 }];
  });
  return { rows, truncated: false };
}

export async function readFile(org: string, file: File): Promise<TextFile> {
  if (/\.json$/i.test(file.name)) return jsonRows(await file.text());
  if (!/\.(csv|xlsx|xls)$/i.test(file.name)) throw new Error(t('Use a .csv, .xlsx or .json file.'));
  const body = new FormData();
  body.append('file', file);
  const res = await fetch(`${orgApi(org)}/sheets/inspect`, { method: 'POST', body, headers: { 'x-portal-request': '1', accept: 'application/json' } });
  const data = (await res.json().catch(() => ({}))) as Sheet & { error?: string; fields?: Record<string, string> };
  if (!res.ok) throw new Error(data.fields?.file ?? data.error ?? t('The file could not be read.'));
  return sheetRows(data);
}

/** The server takes 500 rows and 256 KB at a time. */
const MOST = 500;
const BYTES = 150_000;

export function batches(rows: readonly FileRow[]): FileRow[][] {
  const out: FileRow[][] = [];
  let size = 0;
  for (const row of rows) {
    const length = new Blob([JSON.stringify(row)]).size;
    const last = out.at(-1);
    if (last && last.length < MOST && size + length <= BYTES) {
      last.push(row);
      size += length;
    } else {
      out.push([row]);
      size = length;
    }
  }
  return out;
}

/** Saves the rows, and says which lines of the file were refused. `onProgress` gets how many rows are through. */
export async function sendRows(org: string, language: string, rows: readonly FileRow[], approve: boolean, onProgress: (done: number) => void): Promise<ImportResult> {
  const all: ImportResult = { saved: 0, same: 0, failed: [] };
  let done = 0;
  for (const batch of batches(rows)) {
    try {
      const part = await importTexts(org, { language, approve, rows: batch.map(({ id, english, value }) => ({ id, english, value })) });
      all.saved += part.saved;
      all.same += part.same;
      all.failed.push(...part.failed.map((f) => ({ row: batch[f.row]!.line, error: f.error })));
    } catch (error) {
      all.failed.push(...batch.map((r) => ({ row: r.line, error: explain(error) })));
    }
    done += batch.length;
    onProgress(done);
  }
  return all;
}
