import {
  Card, DownloadButton, errorMessage, FormDialog, FormText, notifyError, notifySuccess, request, rules as fields, StatusChip, useApi, usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { analyticsApi, type ImportPreview, type PlanVersion, type VersionsAnswer } from './api.ts';
import { when } from './format.ts';
import { Loaded } from './Shared.tsx';

const NAMES: Record<string, string> = { settings: 'Settings changed', rules: 'Rules changed', imported: 'Brought in from a file', reset: 'Reset', started: 'Where it started' };
const nameOf = (v: PlanVersion) => NAMES[v.action] ?? `Version ${v.action.replace(/\D/g, '')} put back`;

const whySchema = y.object({ reason: fields.text(300).required('Say why').min(3, 'Say why') });

type WhyProps = Readonly<{ title: string; text: string; submitLabel: string; send: (reason: string) => Promise<unknown>; done: string; onClose: () => void; onDone: () => void; children?: ReactNode }>;

/** A change of everything at once: it asks for the reason, which the history keeps. */
function WhyDialog({ title, text, submitLabel, send, done, onClose, onDone, children }: WhyProps) {
  const form = useSchemaForm(whySchema, {
    defaultValues: { reason: '' },
    onSubmit: async ({ reason }) => {
      await send(reason);
      notifySuccess(done);
      onClose();
      onDone();
    },
  });
  return (
    <FormDialog title={title} description={text} submitLabel={submitLabel} danger form={form} onClose={onClose}>
      {children}
      <FormText name="reason" label="Why" autoFocus />
    </FormDialog>
  );
}

const DELETES = 'If it keeps events for less long, older ones are deleted within a few hours.';

/** Every change of the settings and rules, newest first, and the way back to any of them. */
export function PlanHistory() {
  const { org } = usePortal();
  const state = useApi<VersionsAnswer>(analyticsApi(org.slug, 'settings/versions'));
  const [back, setBack] = useState<PlanVersion | null>(null);
  return (
    <Card title="Every change">
      <Loaded state={state}>
        {(d) => d.versions.length === 0 ? (
          <Typography variant="body2" color="text.secondary">Nothing has been changed yet.</Typography>
        ) : (
          <Stack component="ol" spacing={2} sx={{ m: 0, p: 0, listStyle: 'none' }}>
            {d.versions.map((v) => (
              <Stack key={v.version} component="li" direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ borderBottom: 1, borderColor: 'divider', pb: 2 }}>
                <Box sx={{ flexGrow: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                  <Typography variant="body2"><strong>{`${v.version}. ${nameOf(v)}`}</strong></Typography>
                  <Typography variant="caption" color="text.secondary">{[v.by, when(v.at)].filter(Boolean).join(' · ')}</Typography>
                  {v.reason && <Typography variant="body2">{v.reason}</Typography>}
                  <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                    {v.changes.map((line) => <Typography key={line} component="li" variant="body2" color="text.secondary">{line}</Typography>)}
                  </Box>
                </Box>
                {v.version === d.current
                  ? <Box><StatusChip label="Holds now" tone="good" /></Box>
                  : <Box><Button color="inherit" variant="outlined" aria-label={`Put version ${v.version} back`} onClick={() => setBack(v)}>Put back</Button></Box>}
              </Stack>
            ))}
          </Stack>
        )}
      </Loaded>
      {back && (
        <WhyDialog
          title={`Put version ${back.version} back?`}
          text={`The settings and rules become what they were after that change. ${DELETES}`}
          submitLabel="Put back"
          done={`Version ${back.version} holds again.`}
          send={(reason) => request(analyticsApi(org.slug, `settings/versions/${back.version}/restore`), { method: 'POST', body: { reason } })}
          onClose={() => setBack(null)}
          onDone={state.reload}
        />
      )}
    </Card>
  );
}

type Picked = { file: unknown; name: string; preview: ImportPreview };

/** The settings and rules as a file, for another organization, and back to the start. */
export function PlanFile() {
  const { org } = usePortal();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [resetting, setResetting] = useState(false);
  const read = async (chosen: File) => {
    try {
      const file = JSON.parse(await chosen.text()) as unknown;
      const preview = await request<ImportPreview>(analyticsApi(org.slug, 'settings/import'), { method: 'POST', body: { file, preview: true } });
      setPicked({ file, name: chosen.name, preview });
    } catch (error) {
      notifyError(error instanceof SyntaxError ? 'This is not a file of tracking settings.' : errorMessage(error));
    }
  };
  const none = () => undefined;
  return (
    <Stack spacing={2}>
      <Card title="Copy to another organization">
        <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <Typography variant="body2" color="text.secondary">Save the settings and rules as a file, and bring them in where you want the same. Rules about single people stay here.</Typography>
          <Stack direction="row" useFlexGap sx={{ gap: 1, flexWrap: 'wrap' }}>
            <DownloadButton path={analyticsApi(org.slug, 'settings/export')} fileName="tracking-settings.json">Save as a file</DownloadButton>
            <Button component="label" color="inherit" variant="outlined">
              Bring in a file
              <input
                type="file" accept=".json,application/json" hidden aria-label="File of tracking settings"
                onChange={(e) => {
                  const chosen = e.target.files?.[0];
                  e.target.value = '';
                  if (chosen) void read(chosen);
                }}
              />
            </Button>
          </Stack>
          {picked && picked.preview.changes.length === 0 && <Alert severity="info">{`Nothing in ${picked.name} is different from here.`}</Alert>}
        </Stack>
      </Card>
      <Card title="Start over">
        <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <Typography variant="body2" color="text.secondary">Everything is tracked and kept again, and every rule goes. The history stays, so you can come back.</Typography>
          <Button color="error" variant="outlined" onClick={() => setResetting(true)}>Reset settings and rules</Button>
        </Stack>
      </Card>
      {picked && picked.preview.changes.length > 0 && (
        <WhyDialog
          title="Use this file?"
          text={`This is what ${picked.name} changes here:`}
          submitLabel="Use it"
          done="The settings and rules of the file hold now."
          send={(reason) => request(analyticsApi(org.slug, 'settings/import'), { method: 'POST', body: { file: picked.file, reason } })}
          onClose={() => setPicked(null)}
          onDone={none}
        >
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {picked.preview.changes.map((line) => <Typography key={line} component="li" variant="body2">{line}</Typography>)}
          </Box>
          {picked.preview.deletesOlder && <Alert severity="warning">Events are kept for less long: older ones are deleted for good within a few hours.</Alert>}
        </WhyDialog>
      )}
      {resetting && (
        <WhyDialog
          title="Reset the settings and rules?"
          text="Everybody and everything is tracked again, and every rule goes."
          submitLabel="Reset"
          done="The tracking settings start over."
          send={(reason) => request(analyticsApi(org.slug, 'settings/reset'), { method: 'POST', body: { reason } })}
          onClose={() => setResetting(false)}
          onDone={none}
        />
      )}
    </Stack>
  );
}
