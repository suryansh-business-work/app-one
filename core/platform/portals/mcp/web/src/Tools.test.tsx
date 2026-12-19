import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { exampleCall, paramsOf, typeText } from './schema.ts';
import { Tools } from './Tools.tsx';
import { API, click, pick, rules, show, tool, tools, type } from './test/fixtures.ts';

const LIST = `GET ${API}/tools`;
const names = () => screen.getAllByRole('row').slice(1).map((r) => r.querySelector('button')!.textContent);

test('lists every tool once, finds them and marks what is off', async () => {
  mockApi({ [LIST]: tools(), [`GET ${API}/settings`]: rules({ blockedTools: ['*.delete_record', 'crm.move_lead'] }) });
  show(<Tools title="Tools" />);
  expect(await screen.findByRole('button', { name: 'list_records' })).toBeInTheDocument();
  expect(names()).toEqual(['list_records', 'delete_record', 'move_lead']);
  expect(await screen.findAllByText('Switched off')).toHaveLength(2);
  type('Search', 'move lead');
  expect(names()).toEqual(['move_lead']);
  type('Search', '');
  await pick('What it does', 'Asks you first');
  expect(names()).toEqual(['delete_record']);
  await pick('Portal', 'CRM');
  expect(screen.getByText('Nothing matches.')).toBeInTheDocument();
  await pick('What it does', 'All');
  expect(names()).toEqual(['move_lead']);
  await pick('Portal', 'Every portal');
  expect(names()).toEqual(['list_records', 'delete_record']);
});

test('shows what a tool needs, who may use it and a call to copy', async () => {
  mockApi({ [LIST]: tools(), [`GET ${API}/settings`]: rules({ blockedTools: ['crm.move_lead'] }) });
  show(<Tools title="Tools" />);
  await screen.findByText('Switched off');
  click('move_lead');
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText('Owners and admins')).toBeInTheDocument();
  expect(dialog.getByText('Switched off by Acme Corp')).toBeInTheDocument();
  expect(within(dialog.getByRole('table')).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['orgNeededtextThe organization.', 'idNeededtext', 'stageNeedednew, won', 'notetextWhy.']);
  expect(dialog.getByLabelText('Example call')).toHaveTextContent('"arguments": { "org": "acme", "id": "<id>", "stage": "new" }');
  click('Close');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  click('list_records');
  expect(await screen.findByText('Nothing.')).toBeInTheDocument();
  expect(screen.getByText('Everybody in the portal')).toBeInTheDocument();
  expect(screen.getByText('On')).toBeInTheDocument();
});

test('pages a long list, and says when there is none or it did not load', async () => {
  const many = Array.from({ length: 30 }, (_, i) => tool({ name: `tool_${i}` }));
  const api = mockApi({ [LIST]: { common: many, portals: [] } });
  const first = show(<Tools title="Tools" />);
  expect(await screen.findByRole('button', { name: 'tool_0' })).toBeInTheDocument();
  click('Go to next page');
  expect(names()).toEqual(['tool_25', 'tool_26', 'tool_27', 'tool_28', 'tool_29']);
  first.unmount();
  api.set(LIST, { common: [], portals: [] });
  const second = show(<Tools title="Tools" />);
  expect(await screen.findByText(/No portal has told its tools yet/)).toBeInTheDocument();
  second.unmount();
  api.set(LIST, { status: 500, body: { error: 'Down' } });
  show(<Tools title="Tools" />);
  expect(await screen.findByText('Down')).toBeInTheDocument();
});

test('reads the kinds of values a schema can ask for', () => {
  const root = { $defs: { Loop: { $ref: '#/$defs/Loop' }, Row: { type: 'object', description: 'A row.' } } };
  expect(typeText({ type: 'array', items: { type: 'integer' } }, root)).toBe('list of whole number');
  expect(typeText({ type: 'array' }, root)).toBe('list');
  expect(typeText({ type: ['null'] }, root)).toBe('any value');
  expect(typeText({ anyOf: [{ $ref: '#/$defs/Row' }, { type: 'null' }], description: 'Mine.' }, root)).toBe('object');
  expect(typeText({ anyOf: [{ type: 'number' }, { type: 'string' }] }, root)).toBe('any value');
  expect(typeText({ $ref: '#/$defs/Loop' }, root)).toBe('any value');
  expect(typeText({ $ref: '#/$defs/Gone' }, root)).toBe('any value');
  const schema = {
    ...root, required: ['count', 'on', 'rows', 'row', 'odd', 'lost'],
    properties: {
      count: { type: 'integer' }, on: { type: 'boolean' }, rows: { type: 'array' }, row: { $ref: '#/$defs/Row', description: 'The row.' }, odd: {}, same: { $ref: '#/$defs/Row' },
      other: { anyOf: [{ $ref: '#/$defs/Row' }, { type: 'null' }], description: 'Mine.' }, maybe: { anyOf: [{ type: 'string', description: 'In.' }, { type: 'null' }] },
    },
  };
  expect(Object.fromEntries(paramsOf({ inputSchema: schema }).map((p) => [p.name, p.description]))).toMatchObject({ row: 'The row.', other: 'Mine.', same: 'A row.', maybe: 'In.', odd: '' });
  expect(paramsOf({ inputSchema: { properties: { a: {} } } })[0]!.required).toBe(false);
  expect((JSON.parse(exampleCall({ name: 'x', inputSchema: schema }, 'acme')) as { params: { arguments: unknown } }).params.arguments).toEqual({ count: 1, on: false, rows: [], row: {}, odd: '<odd>', lost: '<lost>' });
});
