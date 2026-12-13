/** Saves text as a file in the browser (no server round trip). */
export function saveFile(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function saveJson(name: string, value: unknown): void {
  saveFile(name, `${JSON.stringify(value, null, 2)}\n`, 'application/json');
}

const cell = (value: unknown) => {
  const text = value === null || value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);
  // Quote everything that could break a row, and defuse spreadsheet formulas.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/** CSV with a header row; `columns` maps column titles to values. */
export function toCsv<T>(rows: readonly T[], columns: Record<string, (row: T) => unknown>): string {
  const titles = Object.keys(columns);
  const lines = [titles.map(cell).join(','), ...rows.map((row) => titles.map((title) => cell(columns[title]?.(row))).join(','))];
  return `${lines.join('\r\n')}\r\n`;
}

/** 2026-12-13 style stamp for file names. */
export const fileStamp = () => new Date().toISOString().slice(0, 10);
