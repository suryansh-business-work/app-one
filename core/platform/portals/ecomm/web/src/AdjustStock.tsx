/** Changes stock by hand: goods that came in, left, or were counted. One or many products at once; all are saved or none. */
import { FormDialog, FormField, FormSelect, FormText, notifySuccess, request, rules, useChoices, useSchemaForm, y } from '@dashapp/platform-ui';
import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { isCount, type Level } from './api.ts';
import { Field, nameOf, useShop, VariantPicker } from './common.tsx';

type Way = 'in' | 'out' | 'count';
const WAYS: Array<{ value: Way; label: string }> = [{ value: 'in', label: 'Goods came in' }, { value: 'out', label: 'Goods left' }, { value: 'count', label: 'I counted the shelf' }];
type Goods = Pick<Level, 'variant' | 'name' | 'label' | 'sku' | 'stock'>;
type StockLine = Goods & { pieces: string };

const lineSchema = y.object({ variant: y.string().defined(), pieces: y.string().trim().defined().test('whole', 'Enter how many.', (v) => isCount(v)) });
export const stockSchema = y.object({
  way: y.string().defined(), lines: y.array(lineSchema).min(1, 'Add at least one product.').defined(), why: rules.textOrNull(), note: rules.text(1000),
});

/** What the stock will be, for the person to check. */
const after = (way: Way, stock: number, pieces: number) => ({ in: stock + pieces, out: stock - pieces, count: pieces })[way];
const lineOf = ({ variant, name, label, sku, stock }: Goods): StockLine => ({ variant, name, label, sku, stock, pieces: '' });

export function AdjustStock({ start = [], onSaved, onClose }: Readonly<{ start?: readonly Goods[]; onSaved: () => void; onClose: () => void }>) {
  const { api } = useShop();
  const reasons = useChoices('stock-movements', 'reason');
  const form = useSchemaForm(stockSchema, {
    defaultValues: { way: 'in' as Way, lines: start.map(lineOf), why: '', note: '' },
    onSubmit: async ({ way, lines, ...more }) => {
      const body = lines.map(({ variant, pieces }) => (way === 'count' ? { variant, count: Number(pieces) } : { variant, change: way === 'in' ? Number(pieces) : -Number(pieces) }));
      await request(`${api}/stock`, { method: 'POST', body: { lines: body, ...more } });
      notifySuccess('The stock was changed.');
      onSaved();
      onClose();
    },
  });
  const { way, lines } = form.watch();
  const setLines = (next: StockLine[]) => {
    form.setValue('lines', next);
    form.clearErrors('lines');
  };

  return (
    <FormDialog title="Change stock" submitLabel="Save the stock" form={form} onClose={onClose}>
      <FormSelect name="way" label="What happened" size="small" options={WAYS} />
      <VariantPicker label="Add a product" onPick={(level) => { if (!lines.some((l) => l.variant === level.variant)) setLines([...lines, lineOf(level)]); }} />
      {lines.map((l, i) => (
        <Stack key={l.variant} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{nameOf(l)}</Typography>
            <Typography variant="caption" color="text.secondary">{l.sku} · {l.stock} now{isCount(l.pieces) && `, ${after(way, l.stock, Number(l.pieces))} after`}</Typography>
          </Box>
          {/* The whole line is the field: the server names the line, not the number in it. */}
          <Box sx={{ width: 170 }}>
            <FormField<StockLine> name={`lines.${i}`}>{({ value, onChange, error }) => <Field label={`Pieces of ${nameOf(l)}`} value={value.pieces} error={error} onChange={(pieces) => onChange({ ...value, pieces })} />}</FormField>
          </Box>
          <IconButton aria-label={`Leave out ${nameOf(l)}`} onClick={() => setLines(lines.filter((x) => x.variant !== l.variant))}><DeleteOutline fontSize="small" /></IconButton>
        </Stack>
      ))}
      <FormSelect name="why" label="Reason" size="small" options={reasons.offered()} none="Not set" />
      <FormText name="note" label="Note" size="small" multiline minRows={2} />
    </FormDialog>
  );
}
