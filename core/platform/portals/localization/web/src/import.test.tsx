import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { explain, languageName, pickLanguage, pluralForms, reads } from './api.ts';
import { API, english, hindi, JOBS, jobs, LANGUAGES, overview, page, renderAt, TEXTS } from './test/fixtures.tsx';
import { ImportDialog } from './ImportDialog.tsx';
import { Texts } from './Texts.tsx';
import { batches, jsonRows, readFile, sheetRows } from './textFile.ts';

// Whole pages, clicked through: a busy machine needs longer than the default five seconds.
vi.setConfig({ testTimeout: 30_000 });

const INSPECT = 'POST /api/o/acme/sheets/inspect';
const IMPORT = `POST ${API}/import`;
const headers = ['ID', 'english', 'translation', 'one'];
const sheet = (rows: string[][], truncated = false) => ({ headers, rows, truncated });
const csv = () => new File(['x'], 'texts.csv');
const json = (value: unknown) => new File([JSON.stringify(value)], 'texts.json');
const choose = async (file: File) => userEvent.upload(await screen.findByLabelText('File with translations'), file, { applyAccept: false });

describe('A file with translations', () => {
  it('is a table with the columns of the export', () => {
    expect(sheetRows(sheet([['t1', 'Leads', "'=लीड", ''], ['t2', '{{count}} leads', '{{count}} लीड', 'एक'], ['t3', 'Save', ' ', ''], ['t4']])).rows).toEqual([
      { id: 't1', english: 'Leads', value: '=लीड', line: 2 },
      { id: 't2', english: '{{count}} leads', value: { one: 'एक', other: '{{count}} लीड' }, line: 3 },
    ]);
    expect(sheetRows({ headers: ['English', 'Translation'], rows: [['Save', 'सहेजें']], truncated: true })).toEqual({ rows: [{ id: '', english: 'Save', value: 'सहेजें', line: 2 }], truncated: true });
    expect(() => sheetRows({ headers: ['Translation'], rows: [], truncated: false })).toThrow('The file needs a column');
    expect(() => sheetRows({ headers: ['id'], rows: [], truncated: false })).toThrow('The file needs a column');
  });

  it('or JSON: the export, or English with its translation', () => {
    expect(jsonRows('{"texts":[{"id":"t1","value":{"other":"x"}},{"id":"t2","value":null},7]}').rows).toEqual([{ id: 't1', english: '', value: { other: 'x' }, line: 1 }]);
    expect(jsonRows('{"Save":"सहेजें","Close":" "}').rows).toEqual([{ id: '', english: 'Save', value: 'सहेजें', line: 1 }]);
    expect(() => jsonRows('[]')).toThrow('The file needs English texts');
    expect(() => jsonRows('{')).toThrow('This is not a JSON file.');
  });

  it('is refused with the reason', async () => {
    const api = mockApi({ [INSPECT]: { status: 400, body: { error: 'Bad file', fields: { file: 'This file is empty.' } } } });
    await expect(readFile('acme', new File([''], 'a.pdf'))).rejects.toThrow('Use a .csv, .xlsx or .json file.');
    await expect(readFile('acme', csv())).rejects.toThrow('This file is empty.');
    api.set(INSPECT, { status: 400, body: { error: 'Bad file' } });
    await expect(readFile('acme', csv())).rejects.toThrow('Bad file');
    api.set(INSPECT, () => new Response('<html>', { status: 502 }));
    await expect(readFile('acme', csv())).rejects.toThrow('The file could not be read.');
  });

  it('goes to the server in parts', () => {
    const rows = (n: number, value: string) => Array.from({ length: n }, (_, line) => ({ id: 't', english: '', value, line }));
    expect(batches([])).toEqual([]);
    expect(batches(rows(501, 'x')).map((b) => b.length)).toEqual([500, 1]);
    expect(batches(rows(3, 'x'.repeat(70_000))).map((b) => b.length)).toEqual([2, 1]);
  });
});

describe('Importing', () => {
  it('shows the rows, saves them and names the refused ones', async () => {
    const api = mockApi({ [LANGUAGES]: overview(), [JOBS]: jobs(), [TEXTS]: page([]), [INSPECT]: sheet([['t1', 'Leads', 'लीड्स', ''], ['t2', '', 'x', '']], true), [IMPORT]: { saved: 1, same: 0, failed: [{ row: 1, error: 'No portal shows this text.' }] } });
    renderAt(<Texts title="Texts" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Import' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Import translations: Hindi (हिन्दी)' }));
    expect(dialog.getByRole('button', { name: 'Import' })).toBeDisabled();
    await choose(csv());
    expect(await dialog.findByText('2 translations found.')).toBeInTheDocument();
    expect(dialog.getByText(/only its first part was read/)).toBeInTheDocument();
    expect(dialog.getByRole('table', { name: 'First rows of the file' })).toHaveTextContent('t2');
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Approve them right away' }));
    const before = api.to(TEXTS).length;
    await userEvent.click(dialog.getByRole('button', { name: 'Import' }));
    expect(await dialog.findByText('Saved 1, unchanged 0, refused 1.')).toBeInTheDocument();
    expect(dialog.getByRole('table', { name: 'Refused rows' })).toHaveTextContent('3No portal shows this text.');
    expect(api.to(IMPORT)[0]!.body).toEqual({ language: 'hi', approve: true, rows: [{ id: 't1', english: 'Leads', value: 'लीड्स' }, { id: 't2', english: '', value: 'x' }] });
    await waitFor(() => expect(api.to(TEXTS).length).toBeGreaterThan(before));
    await userEvent.click(dialog.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says when a file is no use, and when the server refuses all of it', async () => {
    mockApi({ [IMPORT]: { status: 500, body: { error: 'Not now.' } } });
    const done: string[] = [];
    renderAt(<ImportDialog language={english} manages={false} onClose={() => done.push('close')} onDone={() => done.push('done')} />);
    expect(screen.getByRole('dialog', { name: 'Import your wording' })).toBeInTheDocument();
    await choose(new File(['{'], 'a.json'));
    expect(await screen.findByText('This is not a JSON file.')).toBeInTheDocument();
    await choose(json({ Save: '' }));
    expect(await screen.findByText('No row of this file has a translation.')).toBeInTheDocument();
    await choose(json({ Save: 'Keep' }));
    expect(await screen.findByText('1 translation found.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByRole('table', { name: 'Refused rows' })).toHaveTextContent('1Not now.');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(done).toEqual(['done', 'close']);
  });

  it('tells when everything went well', async () => {
    let resolve = (_answer: unknown) => {};
    const promise = new Promise<unknown>((done) => { resolve = done; });
    mockApi({ [IMPORT]: () => promise });
    renderAt(<ImportDialog language={hindi} manages onClose={() => {}} onDone={() => {}} />);
    await userEvent.upload(screen.getByLabelText('File with translations'), []);
    await choose(json({ Save: 'सहेजें' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Import' }));
    expect(await screen.findByRole('progressbar', { name: 'Importing' })).toBeInTheDocument();
    resolve({ saved: 1, same: 0, failed: [] });
    expect(await screen.findByText('Saved 1, unchanged 0, refused 0.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

it('picks the language, its name and its plural forms', () => {
  const o = overview({ default: 'ar' });
  expect(pickLanguage(o, 'hi', undefined)).toBe('hi');
  expect(pickLanguage(o, 'fr', 'hi')).toBe('hi');
  expect(pickLanguage(o, null, undefined)).toBe('ar');
  expect(pickLanguage(overview(), null, 'en')).toBe('hi');
  expect(pickLanguage(overview({ languages: [english] }), null)).toBeNull();
  expect(languageName(english)).toBe('English');
  expect(languageName({ name: 'Own', nativeName: '' })).toBe('Own');
  expect(pluralForms('ar')).toEqual(['zero', 'one', 'two', 'few', 'many', 'other']);
  expect(reads(null)).toBe('');
  expect(explain(new Error('x'))).toBe('x');
});
