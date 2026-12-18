/** Opens a return for a delivered order: which pieces come back, and why. */
import { FormDialog, notifySuccess, request, useChoices } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { isCount, type Order, type Return } from '../api.ts';
import { Choice, Field, Photo, useSection, useShop, type Errors } from '../common.tsx';

export function OpenReturn({ order, late, onClose }: Readonly<{ order: Order; late: boolean; onClose: () => void }>) {
  const { api } = useShop();
  const { base } = useSection('returns');
  const navigate = useNavigate();
  const reasons = useChoices('returns', 'reason');
  const [pieces, setPieces] = useState<Record<string, string>>({});
  const [why, setWhy] = useState('');
  const [comments, setComments] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const chosen = order.lines.filter((l) => Number(pieces[l.variant] || 0) !== 0);

  const submit = async () => {
    const wrong = chosen.find((l) => !isCount(pieces[l.variant]!));
    if (wrong) return setErrors({ [wrong.variant]: 'Enter a whole number.' });
    if (!chosen.length) return setErrors({ lines: 'Enter how many pieces come back.' });
    setErrors({});
    const saved = await request<Return>(`${api}/returns`, {
      method: 'POST', body: { order: order.record.id, lines: chosen.map((l) => ({ variant: l.variant, quantity: Number(pieces[l.variant]) })), why: why || null, comments, late },
    });
    notifySuccess('The return was opened.');
    return navigate(`${base}/${saved.record.id}`);
  };
  // The server names a line by its place in what was sent.
  const refused = (fields: Errors) => setErrors(Object.fromEntries(Object.entries(fields).map(([key, message]) => {
    const line = /^lines\.(\d+)$/.exec(key);
    return [line ? chosen[Number(line[1])]!.variant : key, message];
  })));

  return (
    <FormDialog title={late ? 'Open a late return' : 'Open a return'} submitLabel="Open the return" onSubmit={submit} onFieldErrors={refused} onClose={onClose}>
      {late && <Alert severity="warning">The days for a return are over. Only go on if the shop agreed to it.</Alert>}
      {order.lines.map((l) => (
        <Stack key={l.variant} direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
          <Photo id={l.image} />
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{l.title}</Typography>
            <Typography variant="caption" color="text.secondary">{l.quantity} ordered{!l.returnable && ' · cannot be returned'}</Typography>
          </Box>
          <Box sx={{ width: 170 }}>
            <Field label={`Pieces of ${l.title}`} value={pieces[l.variant] ?? ''} disabled={!l.returnable} error={errors[l.variant]}
              onChange={(value) => setPieces((now) => ({ ...now, [l.variant]: value }))} />
          </Box>
        </Stack>
      ))}
      {errors.lines && <Typography variant="caption" color="error" role="alert">{errors.lines}</Typography>}
      <Choice label="Reason" value={why} onChange={setWhy} options={reasons.offered()} empty="Not set" error={errors.why} />
      <Field label="What the customer says" value={comments} onChange={setComments} error={errors.comments} multiline />
    </FormDialog>
  );
}
