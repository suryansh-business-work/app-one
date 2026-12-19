/**
 * Notices by email: which of the things that happen in other portals are also emailed to the people they are about,
 * or to the owners and admins. Owners and admins switch each kind on or off; everyone can see what it looks like.
 */
import { canManage, Card, DetailDrawer, errorMessage, formatDateTime, HtmlPreview, notifySuccess, SectionHeader, sectionPath, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Loading, Problem } from './common.tsx';
import { noticePreviewPath, noticesPath, saveNotice, type NoticePreview, type NoticeRule } from './deskApi.ts';

function Preview({ rule, onClose }: Readonly<{ rule: NoticeRule; onClose: () => void }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<NoticePreview>(noticePreviewPath(org.slug, rule.kind));
  return (
    <DetailDrawer open onClose={onClose} title={rule.label} subtitle="With sample values">
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && (
        <Stack spacing={2}>
          {data.stopped && <Alert severity="warning">{data.stopped}</Alert>}
          <Typography variant="body2" color="text.secondary">
            {data.own ? `Your template ${data.template}.` : `The ready-made text. Add ${data.template} under Email templates to change it.`}
          </Typography>
          <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>Subject: {data.subject}</Typography>
          <HtmlPreview html={data.html} title="Email preview" height={420} />
        </Stack>
      )}
    </DetailDrawer>
  );
}

function Rule({ rule, editable, onSaved, onPreview }: Readonly<{ rule: NoticeRule; editable: boolean; onSaved: (items: NoticeRule[]) => void; onPreview: () => void }>) {
  const { org } = usePortal();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const turn = async (enabled: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      const { items } = await saveNotice(org.slug, rule.kind, { version: rule.version, enabled });
      notifySuccess(enabled ? `"${rule.label}" is emailed from now on.` : `"${rule.label}" is not emailed any more.`);
      onSaved(items);
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box component="li" sx={{ py: 1, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'flex-start' }}>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{rule.label}</Typography>
          <Typography variant="body2" color="text.secondary">{rule.about}</Typography>
          {rule.updatedAt && <Typography variant="caption" color="text.secondary" component="div">Changed {formatDateTime(rule.updatedAt)}{rule.updatedBy && ` by ${rule.updatedBy}`}</Typography>}
        </Box>
        <Switch checked={rule.enabled} disabled={!editable || busy} onChange={(e) => void turn(e.target.checked)} slotProps={{ input: { 'aria-label': `Email: ${rule.label}` } }} />
      </Stack>
      {rule.enabled && rule.templateId && !rule.templateActive && <Alert severity="warning" sx={{ my: 0.5 }}>Your template {rule.template} is switched off, so nothing goes out.</Alert>}
      {problem && <Alert severity="error" sx={{ my: 0.5 }}>{problem}</Alert>}
      <Button size="small" onClick={onPreview} aria-label={`Preview: ${rule.label}`}>Preview</Button>
    </Box>
  );
}

export function Notices({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const { data, error, reload } = useApi<{ items: NoticeRule[] }>(noticesPath(org.slug));
  const [saved, setSaved] = useState<NoticeRule[] | null>(null);
  const [open, setOpen] = useState<NoticeRule | null>(null);
  const items = saved ?? data?.items;
  const editable = canManage(session, org);
  const groups = [...new Set(items?.map((i) => i.group))];
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="What happens in your other portals and is also sent by email, once each time. Amounts and private notes are never in these emails."
        actions={<Button component={RouterLink} to={sectionPath(org.slug, 'email-templates')}>Change the texts</Button>}
      />
      {!editable && <Alert severity="info">Only owners and admins of the organization can change these.</Alert>}
      <Typography variant="body2" color="text.secondary">
        The <Link component={RouterLink} to={sectionPath(org.slug, 'sending-rules')}>sending rules</Link> for email hold here too.
      </Typography>
      {error && <Problem error={error} retry={reload} />}
      {!items && !error && <Loading />}
      {items && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 2, alignItems: 'start' }}>
          {groups.map((g) => (
            <Card key={g} title={g}>
              <Box component="ul" aria-label={g} sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {items.filter((i) => i.group === g).map((i) => <Rule key={i.kind} rule={i} editable={editable} onSaved={setSaved} onPreview={() => setOpen(i)} />)}
              </Box>
            </Card>
          ))}
        </Box>
      )}
      {open && <Preview rule={open} onClose={() => setOpen(null)} />}
    </Stack>
  );
}
