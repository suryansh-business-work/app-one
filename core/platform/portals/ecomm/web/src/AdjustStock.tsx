/** Changes stock by hand: goods that came in, left, or were counted. One or many products at once; all are saved or none. */
import { FormDialog, notifySuccess, request, useChoices } from '@dashapp/platform-ui';
import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { isCount, type Level } from './api.ts';
import { Choice, Field, nameOf, useShop, VariantPicker, type Errors } from './common.tsx';

type Way = 'in' | 'out' | 'count';
const WAYS: Array<{ value: Way; label: string }> = [{ value: 'in', label: 'Goods came in' }, { value: 'out', label: 'Goods left' }, { value: 'count', label: 'I counted the shelf' }];
type StockLine = Pick<Level, 'variant' | 'name' | 'label' | 'sku' | 'stock'>;

/** What the stock will be, for the person to check. */
const after = (way: Way, stock: number, pieces: number) => ({ in: stock + pieces, out: stock - pieces, count: pieces })[way];

export function AdjustStock({ start = [], onSaved, onClose }: Readonly<{ start?: StockLine[]; onSaved: () => void; onClose: () => void }>) {
  const { api } = useShop();
  const reasons = useChoices('stock-movements', 'reason');
  const [way, setWay] = useState<Way>('in');
  const [lines, setLines] = useState<StockLine[]>(start);
  const [pieces, setPieces] = useState<Record<string, string>>({});
  const [why, setWhy] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const typed = (l: StockLine) => pieces[l.variant] ?? '';

  const submit = async () => {
    const found = Object.fromEntries(lines.flatMap((l, i) => (isCount(typed(l)) ? [] : [[`lines.${i}`, 'Enter how many.']])));
    if (!lines.length) found.lines = 'Add at least one product.';
    setErrors(found);
    if (Object.keys(found).length) return;
    const line = (l: StockLine) => {
      const n = Number(typed(l));
      return way === 'count' ? { variant: l.variant, count: n } : { variant: l.variant, change: way === 'in' ? n : -n };
    };
    await request(`${api}/stock`, { method: 'POST', body: { lines: lines.map(line), why: why || null, note } });
    notifySuccess('The stock was changed.');
    onSaved();
    onClose();
  };

  return (
    <FormDialog title="Change stock" submitLabel="Save the stock" onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}>
      <Choice label="What happened" value={way} onChange={(v) => setWay(v as Way)} options={WAYS} />
      <VariantPicker label="Add a product" onPick={(level) => setLines((now) => (now.some((l) => l.variant === level.variant) ? now : [...now, level]))} />
      {lines.map((l, i) => (
        <Stack key={l.variant} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{nameOf(l)}</Typography>
            <Typography variant="caption" color="text.secondary">{l.sku} · {l.stock} now{isCount(typed(l)) && `, ${after(way, l.stock, Number(typed(l)))} after`}</Typography>
          </Box>
          <Box sx={{ width: 170 }}><Field label={`Pieces of ${nameOf(l)}`} value={typed(l)} error={errors[`lines.${i}`]} onChange={(value) => setPieces((now) => ({ ...now, [l.variant]: value }))} /></Box>
          <IconButton aria-label={`Leave out ${nameOf(l)}`} onClick={() => setLines((now) => now.filter((x) => x !== l))}><DeleteOutline fontSize="small" /></IconButton>
        </Stack>
      ))}
      {errors.lines && <Typography variant="caption" color="error" role="alert">{errors.lines}</Typography>}
      <Choice label="Reason" value={why} onChange={setWhy} options={reasons.offered()} empty="Not set" error={errors.why} />
      <Field label="Note" value={note} onChange={setNote} error={errors.note} multiline />
    </FormDialog>
  );
}
