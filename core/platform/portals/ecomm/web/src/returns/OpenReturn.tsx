/** Opens a return for a delivered order: which pieces come back, and why. */
import { FormDialog, FormSelect, FormText, notifySuccess, request, rules, useChoices, useSchemaForm, y } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useNavigate } from 'react-router-dom';
import type { Order, Return } from '../api.ts';
import { count, fitted, linesAt } from '../checks.ts';
import { Photo, useSection, useShop } from '../common.tsx';

const NONE = 'Enter how many pieces come back.';
const returnSchema = y.object({
  pieces: y.array(count()).defined().test('some', NONE, (all) => all.some((n) => Number(n) !== 0)), why: rules.text(), comments: rules.text(5000),
});

export function OpenReturn({ order, late, onClose }: Readonly<{ order: Order; late: boolean; onClose: () => void }>) {
  const { api } = useShop();
  const { base } = useSection('returns');
  const navigate = useNavigate();
  const reasons = useChoices('returns', 'reason');
  const form = useSchemaForm(returnSchema, {
    defaultValues: { pieces: order.lines.map(() => ''), why: '', comments: '' },
    onSubmit: async ({ pieces, why, comments }) => {
      const at = pieces.flatMap((n, i) => (Number(n) ? [i] : []));
      const lines = at.map((i) => ({ variant: order.lines[i]!.variant, quantity: Number(pieces[i]) }));
      const saved = await fitted(request<Return>(`${api}/returns`, { method: 'POST', body: { order: order.record.id, lines, why: why || null, comments, late } }), linesAt('pieces', at));
      notifySuccess('The return was opened.');
      await navigate(`${base}/${saved.record.id}`);
    },
  });

  return (
    <FormDialog title={late ? 'Open a late return' : 'Open a return'} submitLabel="Open the return" form={form} onClose={onClose}>
      {late && <Alert severity="warning">The days for a return are over. Only go on if the shop agreed to it.</Alert>}
      {order.lines.map((l, i) => (
        <Stack key={l.variant} direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
          <Photo id={l.image} />
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{l.title}</Typography>
            <Typography variant="caption" color="text.secondary">{l.quantity} ordered{!l.returnable && ' · cannot be returned'}</Typography>
          </Box>
          <Box sx={{ width: 170 }}>
            <FormText name={`pieces.${i}`} label={`Pieces of ${l.title}`} size="small" disabled={!l.returnable} />
          </Box>
        </Stack>
      ))}
      <FormSelect name="why" label="Reason" size="small" options={reasons.offered()} none="Not set" />
      <FormText name="comments" label="What the customer says" size="small" multiline minRows={2} />
    </FormDialog>
  );
}
