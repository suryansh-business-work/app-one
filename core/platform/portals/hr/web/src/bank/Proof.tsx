/** The proof of a bank change, shown in place. Opening it is written down: who looked, and when. */
import { errorMessage, formatDateTime } from '@dashapp/platform-ui';
import OpenInNew from '@mui/icons-material/OpenInNew';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrPost, parseJson, type Rec } from '../api.ts';

type Shown = { proofUrl: string; proofViews: string };
type View = { by: string; at: string };

export function Proof({ org, rec }: Readonly<{ org: string; rec: Rec }>) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [picture, setPicture] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const views = parseJson<View[]>(shown?.proofViews ?? rec.values.proofViews, []);
  const show = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setShown(await hrPost<Shown>(org, `bank-requests/${encodeURIComponent(rec.id)}/proof`));
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack spacing={1}>
      {shown ? (
        <>
          {picture
            ? <Box component="img" src={shown.proofUrl} alt="The proof the employee attached" onError={() => setPicture(false)} sx={{ maxWidth: '100%', maxHeight: 480, objectFit: 'contain', alignSelf: 'flex-start' }} />
            : <Typography variant="body2" color="text.secondary">This proof is a document: open it to read it.</Typography>}
          <Link href={shown.proofUrl} target="_blank" rel="noopener noreferrer">Open the proof <OpenInNew fontSize="inherit" /></Link>
        </>
      ) : <Box><Button variant="outlined" color="inherit" disabled={busy} onClick={() => void show()}>Show the proof</Button></Box>}
      {problem && <Alert severity="error">{problem}</Alert>}
      {views.length === 0 && <Typography variant="caption" color="text.secondary">Who looks at it is written down.</Typography>}
      {views.length > 0 && (
        <Box component="ul" aria-label="Who looked at the proof" sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {views.map((v) => <Typography key={`${v.at}${v.by}`} component="li" variant="caption" color="text.secondary">{`Seen by ${v.by}, ${formatDateTime(v.at)}`}</Typography>)}
        </Box>
      )}
    </Stack>
  );
}
