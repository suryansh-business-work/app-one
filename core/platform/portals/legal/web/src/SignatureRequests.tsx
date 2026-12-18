/**
 * Every person asked by email to sign a document or contract, or to accept a policy: who has answered, who has not,
 * and the evidence of each answer. People are asked from the document, contract or policy itself.
 */
import { LogView, sectionPath, StatusChip, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { str } from './api.ts';
import { toneOf, useLabel, useModule } from './common.tsx';
import { fresh, RequestActions, WAITING } from './Signing.tsx';

const SECTIONS: Record<string, string> = { document: 'documents', contract: 'contracts', policy: 'policies' };

const tone = (field: string, value: string) => (WAITING.includes(value) ? 'warn' : toneOf(field, value));

/** What one person was asked for, where it stands now and what can still be done. */
function OneRequest({ record, onChanged }: Readonly<{ record: PortalRecord; onChanged: () => void }>) {
  const { org } = usePortal();
  const label = useLabel('signature-requests', 'status');
  const [now, setNow] = useState(record);
  const kind = str(now.values.kind);
  const status = str(now.values.status);
  const target = `${sectionPath(org.slug, SECTIONS[kind])}?open=${encodeURIComponent(str(now.values[kind]))}`;
  const refresh = async () => {
    onChanged();
    setNow(await fresh(org.slug, 'signature-requests', now));
  };
  return (
    <Stack direction="row" sx={{ gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
      <StatusChip label={label(status)} tone={tone('status', status)} />
      <Link component={RouterLink} to={target} variant="body2">Open “{str(now.values.title)}”</Link>
      <RequestActions request={now} onChanged={() => void refresh()} />
    </Stack>
  );
}

export function SignatureRequests({ title }: Readonly<{ title: string }>) {
  const module = useModule('signature-requests');
  const [reloadKey, setReloadKey] = useState(0);
  return (
    <Stack spacing={2}>
      <Typography variant="h1">{title}</Typography>
      <LogView
        module={module}
        tabs={{ field: 'status', all: 'All' }}
        filters={['kind']}
        columns={['title', 'kind', 'signerName', 'signerEmail', 'status', 'sentAt', 'closedAt']}
        tone={tone}
        reloadKey={reloadKey}
        empty="Nobody has been asked yet. Open a document, contract or policy to ask people."
        detailExtra={(r) => <OneRequest key={r.id} record={r} onChanged={() => setReloadKey((k) => k + 1)} />}
      />
    </Stack>
  );
}
