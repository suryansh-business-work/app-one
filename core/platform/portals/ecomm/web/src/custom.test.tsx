import { definition } from './test/fixtures.tsx';
import { custom } from './custom.tsx';
import { valuesOf } from './values.ts';

test('every own section of the portal has a page', () => {
  const own = definition.sections.filter((s) => s.kind === 'custom').map((s) => s.id);
  expect(Object.keys(custom).sort()).toEqual(['overview', ...own].sort());
});

test('what was typed so far, as the server takes it', () => {
  const fields = ['lowStockAt', 'name'].map((key) => definition.modules.find((m) => m.id === 'products')!.fields.find((f) => f.key === key)!);
  expect(valuesOf(fields, { lowStockAt: '3', name: ' ' })).toEqual({ lowStockAt: 3, name: null });
});
