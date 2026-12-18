import { definition } from './test/fixtures.tsx';
import { custom } from './custom.tsx';
import { recordValues } from './values.ts';

test('every own section of the portal has a page', () => {
  const own = definition.sections.filter((s) => s.kind === 'custom').map((s) => s.id);
  expect(Object.keys(custom).sort()).toEqual(['overview', ...own].sort());
});

test('a number that is none is named', () => {
  const field = definition.modules.find((m) => m.id === 'products')!.fields.find((f) => f.key === 'lowStockAt')!;
  expect(recordValues([field], { lowStockAt: 'few' }).errors).toEqual({ lowStockAt: 'Enter a number' });
  expect(recordValues([field], { lowStockAt: '3' })).toEqual({ values: { lowStockAt: 3 }, errors: {} });
});
