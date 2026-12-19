/** The steps for each AI app, for one portal's address. */
import { t } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { GUIDES, type Place } from './guides.ts';
import { CopyText } from './parts.tsx';

export function ClientGuides({ place }: Readonly<{ place: Place }>) {
  const [id, setId] = useState(GUIDES[0]!.id);
  const guide = GUIDES.find((g) => g.id === id)!;
  return (
    <Stack spacing={1.5}>
      <Tabs value={id} onChange={(_, next: string) => setId(next)} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile aria-label={t('AI app')}>
        {GUIDES.map((g) => <Tab key={g.id} value={g.id} id={`guide-${g.id}`} aria-controls="guide-steps" label={t(g.name)} />)}
      </Tabs>
      <Stack spacing={1.5} role="tabpanel" id="guide-steps" aria-labelledby={`guide-${id}`}>
        <Box component="ol" sx={{ m: 0, pl: 2.5, '& li': { mb: 0.75 } }}>
          {guide.steps.map((s) => <Typography key={s} component="li" variant="body2">{t(s)}</Typography>)}
        </Box>
        {guide.copy?.(place).map((c) => (
          <Box key={c.label}>
            <Typography variant="caption" color="text.secondary">{t(c.label)}</Typography>
            <CopyText label={t(c.label)} text={c.text} />
          </Box>
        ))}
        {guide.note && <Alert severity="info">{t(guide.note)}</Alert>}
      </Stack>
    </Stack>
  );
}
