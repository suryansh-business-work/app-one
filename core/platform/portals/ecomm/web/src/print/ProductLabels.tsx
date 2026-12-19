/** Labels to stick on goods: the name, the price, the date it keeps until and the barcode. */
import { Form, formatDate, formatMoney, FormNumber, FormSwitch, rules, useSchemaForm, y } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { Level } from '../api.ts';
import { nameOf, Row } from '../common.tsx';
import { Barcode } from './Barcode.tsx';
import { LABELS, PrintDialog } from './PrintDialog.tsx';

export type Labelled = Pick<Level, 'variant' | 'name' | 'label' | 'sku' | 'barcode' | 'price' | 'stock' | 'batch' | 'expiresOn'>;
/** More would keep the browser busy for long. */
const MOST = 500;
const copiesSchema = y.object({ each: rules.whole(1, 100, 'Enter a whole number from 1 to 100.'), asStock: y.boolean().defined() });

function Label({ of }: Readonly<{ of: Labelled }>) {
  const small = [of.batch && `Batch ${of.batch}`, of.expiresOn && `Best before ${formatDate(of.expiresOn)}`].filter(Boolean).join(' · ');
  return (
    <Box className="print-label">
      <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{nameOf(of)}</Typography>
      <Typography variant="body2">{formatMoney(of.price)}</Typography>
      {small && <Typography variant="caption" component="div">{small}</Typography>}
      <Barcode text={of.barcode || of.sku} />
    </Box>
  );
}

export function ProductLabels({ goods, onClose }: Readonly<{ goods: readonly Labelled[]; onClose: () => void }>) {
  const form = useSchemaForm(copiesSchema, { defaultValues: { each: '1', asStock: false } });
  const { each, asStock } = form.watch();
  const copies = copiesSchema.isValidSync({ each, asStock }) ? Number(each) : 0;
  const labels = goods.flatMap((g) => Array.from({ length: asStock ? Math.max(0, g.stock) : copies }, (_, i) => <Label key={`${g.variant}-${i}`} of={g} />));
  const fits = labels.length <= MOST;
  return (
    <PrintDialog title="Product labels" onClose={onClose} disabled={!labels.length || !fits} tools={(
      <Form form={form} label="How many labels" spacing={1}>
        <Row>
          <FormNumber name="each" label="Labels of each" size="small" disabled={asStock} />
          <FormSwitch name="asStock" label="As many as there are in stock" />
        </Row>
        {!fits && <Alert severity="warning">{`These are ${labels.length} labels. At most ${MOST} print at once.`}</Alert>}
        {labels.length === 0 && <Alert severity="info">No labels.</Alert>}
      </Form>
    )}>
      {fits && <Box sx={{ ...LABELS, gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>{labels}</Box>}
    </PrintDialog>
  );
}
