/** `/guide`: how to connect an AI app, for anyone (no sign-in). It names no organization and no person. */
import { SectionHeader, t } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { ClientGuides } from './ClientGuides.tsx';
import { CopyText } from './parts.tsx';

/** The MCP address of a portal next to this one: `https://mcp.example.com` gives `https://crm.example.com/mcp`. */
export function addressOf(origin: string, portal: string): string {
  const url = new URL(origin);
  url.hostname = url.hostname.replace(/^mcp\./, `${portal}.`);
  return `${url.origin}/mcp`;
}

export function Guide({ origin }: Readonly<{ origin: string }>) {
  const [typed, setTyped] = useState('crm');
  const id = typed.toLowerCase().replace(/[^a-z0-9-]/g, '') || 'crm';
  const place = { id, name: id, url: addressOf(origin, id) };
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, sm: 6 }, px: 2 }}>
      <Paper variant="outlined" component="main" sx={{ maxWidth: 760, mx: 'auto', p: { xs: 2, sm: 4 } }}>
        <Stack spacing={2.5}>
          <SectionHeader
            title={t('Connect an AI app')}
            description={t('Let Claude, ChatGPT and other AI apps work in your portals, as you and with your own access.')}
            actions={<Button href="/" variant="contained" color="inherit">{t('Open the portal')}</Button>}
          />
          <TextField size="small" label={t('Portal')} value={typed} onChange={(e) => setTyped(e.target.value)} helperText={t('The first part of the portal’s address, such as crm or support.')} sx={{ maxWidth: 360 }} />
          <CopyText label={t('Address')} text={place.url} />
          <ClientGuides place={place} />
          <Box>
            <Typography variant="h2">{t('What an app may do')}</Typography>
            <Box component="ul" sx={{ mt: 1, mb: 0, pl: 2.5 }}>
              <Typography component="li" variant="body2">{t('It only gets the portal you connect, in the organization you choose.')}</Typography>
              <Typography component="li" variant="body2">{t('It sees and does only what you may see and do there. Lose that access, and the app loses it too.')}</Typography>
              <Typography component="li" variant="body2">{t('It only reads, unless you let it change data. Before it deletes anything, it has to ask you.')}</Typography>
              <Typography component="li" variant="body2">{t('Every call is written down for your organization: who, which app, which tool and whether it worked. The data it read or wrote is not kept there.')}</Typography>
            </Box>
          </Box>
        </Stack>
      </Paper>
    </Box>
  );
}
