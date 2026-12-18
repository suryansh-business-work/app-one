/** An order as a page to print or keep as PDF: the invoice, or the packing slip without prices. */
import { formatDate, formatMoney, ScrollBox } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import GlobalStyles from '@mui/material/GlobalStyles';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { num, text, type Address, type Order, type OrderLine } from '../api.ts';
import { AddressText } from '../common.tsx';
import { Totals } from './Totals.tsx';

/** On paper only the document shows, on white. */
const paper = (
  <GlobalStyles styles={{ '@media print': {
    'body *': { visibility: 'hidden' },
    '#order-paper, #order-paper *': { visibility: 'visible', color: '#000 !important' },
    '#order-paper': { position: 'absolute', inset: 0, background: '#fff' },
    '.MuiDialog-paper': { boxShadow: 'none !important', maxHeight: 'none !important' },
  } }} />
);

function Party({ label, address, name }: Readonly<{ label: string; address: Address; name: string }>) {
  return (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <AddressText value={{ ...address, name: address.name || name }} />
    </Box>
  );
}

function Lines({ lines, prices }: Readonly<{ lines: OrderLine[]; prices: boolean }>) {
  const codes = prices && lines.some((l) => l.taxCode);
  return (
    <ScrollBox label="Products">
      <Table size="small" aria-label="Products">
        <TableHead>
          <TableRow>
            <TableCell>Product</TableCell>
            {codes && <TableCell>Tax code</TableCell>}
            <TableCell align="right">Pieces</TableCell>
            {prices && <><TableCell align="right">Price</TableCell><TableCell align="right">Tax</TableCell><TableCell align="right">Amount</TableCell></>}
          </TableRow>
        </TableHead>
        <TableBody>
          {lines.map((l) => (
            <TableRow key={l.variant}>
              <TableCell>{l.title}<Typography variant="caption" color="text.secondary" component="div">{l.sku}</Typography></TableCell>
              {codes && <TableCell>{l.taxCode}</TableCell>}
              <TableCell align="right">{l.quantity}</TableCell>
              {prices && <><TableCell align="right">{formatMoney(l.price)}</TableCell><TableCell align="right">{l.taxRate}%</TableCell><TableCell align="right">{formatMoney(l.gross)}</TableCell></>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}

export function Invoice({ order, kind, onClose }: Readonly<{ order: Order; kind: 'invoice' | 'slip'; onClose: () => void }>) {
  const { record, shop } = order;
  const prices = kind === 'invoice';
  const title = prices ? 'Invoice' : 'Packing slip';
  const contact = [shop.address, shop.email, shop.phone, shop.website, shop.taxNumber && `Tax number: ${shop.taxNumber}`].filter(Boolean).join('\n');
  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth aria-label={title}>
      {paper}
      <DialogContent id="order-paper">
        <Stack spacing={2}>
          <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between' }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="h2">{shop.legalName || shop.shopName || 'Your shop'}</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{contact}</Typography>
            </Box>
            <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
              <Typography variant="h2">{title}</Typography>
              <Typography variant="body2">{text(record, 'number')}</Typography>
              <Typography variant="body2">{formatDate(record.createdAt.slice(0, 10))}</Typography>
            </Box>
          </Stack>
          <Stack direction="row" spacing={2}>
            <Party label="Deliver to" address={order.delivery} name={text(record, 'customerName')} />
            {prices && <Party label="Bill to" address={order.billing ?? order.delivery} name={text(record, 'customerName')} />}
          </Stack>
          <Lines lines={order.lines} prices={prices} />
          {prices && (
            <Box sx={{ alignSelf: 'flex-end', width: 300 }}>
              <Totals of={order} paid={num(record, 'paid')} refunded={num(record, 'refunded')} due={num(record, 'due')} />
            </Box>
          )}
          {text(record, 'note') && <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>Note: {text(record, 'note')}</Typography>}
          {prices && shop.invoiceNote && <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-line' }}>{shop.invoiceNote}</Typography>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose}>Close</Button>
        <Button variant="contained" color="inherit" onClick={() => window.print()}>Print or save as PDF</Button>
      </DialogActions>
    </Dialog>
  );
}
