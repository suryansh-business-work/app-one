/** A page to print or keep as PDF. On paper only the sheets show, black on white, each on a page of its own. */
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import GlobalStyles from '@mui/material/GlobalStyles';
import Stack from '@mui/material/Stack';
import type { ReactNode } from 'react';

const onPaper = (
  <GlobalStyles styles={{ '@media print': {
    'body > *:not(.MuiDialog-root), .MuiBackdrop-root, .MuiDialogActions-root, .print-tools': { display: 'none !important' },
    '.MuiDialog-root, .MuiDialog-container, .MuiDialog-paper, .MuiDialogContent-root, .print-sheets *': { overflow: 'visible !important' },
    '.MuiDialog-root, .MuiDialog-container, .MuiDialog-paper': { position: 'static !important', display: 'block !important', height: 'auto !important', maxHeight: 'none !important', maxWidth: 'none !important', margin: '0 !important', boxShadow: 'none !important', background: '#fff !important' },
    '.print-sheets, .print-sheets *': { color: '#000 !important' },
    '.print-sheet + .print-sheet': { breakBefore: 'page' },
    '.print-label': { breakInside: 'avoid' },
  } }} />
);

/** `tools`: what chooses the sheets; it does not go on paper. */
export function PrintDialog({ title, tools, disabled, children, onClose }: Readonly<{ title: string; tools?: ReactNode; disabled?: boolean; children: ReactNode; onClose: () => void }>) {
  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth aria-label={title}>
      {onPaper}
      <DialogContent>
        {tools && <Stack className="print-tools" spacing={1.5} sx={{ mb: 2 }}>{tools}</Stack>}
        <Stack className="print-sheets" spacing={4}>{children}</Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose}>Close</Button>
        <Button variant="contained" color="inherit" disabled={disabled} onClick={() => window.print()}>Print or save as PDF</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Labels side by side, with lines to cut along. */
export const LABELS = { display: 'grid', gap: 1, '& > *': { border: '1px dashed', borderColor: 'divider', borderRadius: 1, p: 1.25, minWidth: 0 } };
