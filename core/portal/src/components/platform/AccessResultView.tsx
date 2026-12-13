import ContentCopy from '@mui/icons-material/ContentCopyOutlined';
import { Alert, Box, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import { useState } from 'react';
import { monoFont } from '../../theme.ts';
import type { AccessResult } from './shared.tsx';

/** The outcome of giving access: emailed, or the temporary password to pass on (shown once, never stored here). */
export function AccessResultView({ result }: Readonly<{ result: AccessResult }>) {
  const [copied, setCopied] = useState(false);
  const what = result.account === 'created' ? 'An account was created' : result.account === 'reset' ? 'A new temporary password was set' : 'They already had an account and keep their password';
  return (
    <Stack spacing={1.5}>
      {result.emailed ? (
        <Alert severity="success">Login details emailed to {result.email}. {what}.</Alert>
      ) : result.emailError ? (
        <Alert severity="warning">{result.emailError}</Alert>
      ) : (
        <Alert severity="info">{what}. No email was sent.</Alert>
      )}
      {result.password && (
        <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: 'action.hover' }}>
          <Typography variant="caption" color="text.secondary">Temporary password for {result.email}. It is shown only now; ask them to change it after signing in.</Typography>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography aria-label="Temporary password" sx={{ fontFamily: monoFont, fontSize: 18, letterSpacing: 1, wordBreak: 'break-all' }}>{result.password}</Typography>
            <Tooltip title={copied ? 'Copied' : 'Copy'}>
              <IconButton aria-label="Copy the password" onClick={() => void navigator.clipboard.writeText(result.password ?? '').then(() => setCopied(true))}>
                <ContentCopy fontSize="small" />
              </IconButton>
            </Tooltip>
          </Stack>
        </Box>
      )}
    </Stack>
  );
}
