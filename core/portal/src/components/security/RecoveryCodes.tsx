import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack } from '@mui/material';
import { useState } from 'react';
import { monoFont } from '../../theme.ts';

/** Shown once, right after they were made. Closing it needs a click on purpose, not on the background. */
export function RecoveryCodes({ codes, onClose }: Readonly<{ codes: string[]; onClose: () => void }>) {
  const [copied, setCopied] = useState(false);
  const text = `DashApp recovery codes\nEach one works once.\n\n${codes.join('\n')}\n`;
  return (
    <Dialog open fullWidth maxWidth="xs" aria-labelledby="codes-title">
      <DialogTitle id="codes-title">Save your recovery codes</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5}>
          <Alert severity="warning">You see these only now. Keep them where you can reach them without your phone. Each one signs you in once.</Alert>
          <Box component="ul" sx={{ m: 0, p: 2, listStyle: 'none', display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1, border: 1, borderColor: 'divider', borderRadius: 1, fontFamily: monoFont, fontSize: 16 }}>
            {codes.map((code) => <li key={code}>{code}</li>)}
          </Box>
          <Stack direction="row" spacing={1.5}>
            <Button variant="outlined" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>Copy</Button>
            <Button variant="outlined" component="a" download="dashapp-recovery-codes.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}>Download</Button>
          </Stack>
          {copied && <Alert severity="success" role="status">Copied.</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}><Button variant="contained" onClick={onClose}>I saved them</Button></DialogActions>
    </Dialog>
  );
}
