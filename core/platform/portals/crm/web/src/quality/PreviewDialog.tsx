/**
 * What a recheck of the lead would change, item by item, with the published model or the draft. Nothing is saved and
 * nothing outside is called: the outside checks keep their last stored results.
 */
import { errorMessage, ScrollBox, StatusChip } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { previewLead, type LeadPreview } from './api.ts';
import { QUALIFICATION, signed, statusOf } from './labels.ts';

export function PreviewDialog({ org, leadId, hasDraft, onClose }: Readonly<{ org: string; leadId: string; hasDraft: boolean; onClose: () => void }>) {
  const [useDraft, setUseDraft] = useState(false);
  const [preview, setPreview] = useState<LeadPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    previewLead(org, leadId, useDraft)
      .then((p) => { if (live) setPreview(p); })
      .catch((e: unknown) => { if (live) { setPreview(null); setError(errorMessage(e)); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [org, leadId, useDraft]);

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="preview-title">
      <DialogTitle id="preview-title">What a recheck would change</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <Stack direction="row" sx={{ gap: 2, flexWrap: 'wrap' }}>
            <FormControlLabel control={<Switch checked={useDraft} disabled={!hasDraft} onChange={(e) => setUseDraft(e.target.checked)} />} label="Use the draft model" />
            <FormControlLabel control={<Switch checked={false} disabled />} label="Call the outside checks" />
          </Stack>
          <Typography variant="caption" color="text.secondary">
            A preview never calls the website, maps or social providers; their last results are used. Nothing is saved.
            {!hasDraft && ' There is no draft model to preview.'}
          </Typography>
          {loading && <Typography variant="body2" role="status">Working it out…</Typography>}
          {error && <Alert severity="error">{error}</Alert>}
          {preview && !loading && (
            <>
              <Typography variant="h6" component="p">
                Score {preview.before ?? '—'} → {preview.after} ({signed(preview.delta)})
              </Typography>
              <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="body2">Qualification:</Typography>
                <StatusChip label={QUALIFICATION[preview.qualificationBefore ?? '']?.label ?? 'Not scored'} tone={QUALIFICATION[preview.qualificationBefore ?? '']?.tone ?? 'neutral'} />
                <span aria-hidden>→</span>
                <StatusChip label={QUALIFICATION[preview.qualificationAfter]?.label ?? preview.qualificationAfter} tone={QUALIFICATION[preview.qualificationAfter]?.tone ?? 'neutral'} />
                <Typography variant="body2" color="text.secondary">Model v{preview.model.version}{preview.model.draft ? ' (draft)' : ''}</Typography>
              </Stack>
              {preview.changes.length === 0 ? (
                <Typography variant="body2" color="text.secondary">No item would change.</Typography>
              ) : (
                <ScrollBox label="Item changes">
                  <Table size="small" aria-label="Item changes">
                    <TableHead>
                      <TableRow><TableCell>Item</TableCell><TableCell>Before</TableCell><TableCell>After</TableCell><TableCell align="right">Points</TableCell></TableRow>
                    </TableHead>
                    <TableBody>
                      {preview.changes.map((c) => (
                        <TableRow key={c.key}>
                          <TableCell>{c.name}</TableCell>
                          <TableCell><StatusChip label={statusOf(c.before).label} tone={statusOf(c.before).tone} /></TableCell>
                          <TableCell><StatusChip label={statusOf(c.after).label} tone={statusOf(c.after).tone} /></TableCell>
                          <TableCell align="right">{c.earnedBefore ?? 0} → {c.earnedAfter ?? 0}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollBox>
              )}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions><Button color="inherit" onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}
