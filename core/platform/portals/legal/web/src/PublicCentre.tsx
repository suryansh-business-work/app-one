/**
 * An organization's legal pages for everyone (`/p/<org>`): its published policies, its grievance officer, and the
 * forms for a grievance, an appeal, a request to legal and a report of content, each only when its settings opened it.
 */
import { Empty, formatDate, KeyValues, Loading, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import portal from '../../portal.json';
import { DAY, useDraft } from './common.tsx';
import { NotOpen, PaperText, PublicShell, useSend, type PublicOrg } from './publicKit.tsx';

type Option = { value: string; label: string };
type FormName = 'grievance' | 'appeal' | 'request' | 'report';
type Centre = {
  org: PublicOrg;
  policies: Array<{ slug: string; title: string; category: string | null; effectiveDate: string | null; updatedAt: string }>;
  officer: { name: string; email: string; phone: string; address: string | null } | null;
  forms: Record<FormName, boolean>;
  requestKinds: Option[];
  /** The kinds of content and the reasons of the report form, while it is open. */
  reporting: { contentKinds: Option[]; reasons: Array<Option & { needsDetails: boolean }> } | null;
};
type Policy = { slug: string; title: string; revision: string | null; effectiveDate: string | null; content: string; updatedAt: string };

export type CentrePage = { org: string; policy?: string; form?: FormName };

const apiOf = (org: string) => `/api/public/legal/${encodeURIComponent(org)}`;
const homeOf = (org: string) => `/p/${encodeURIComponent(org)}`;
const day = (value: string) => formatDate(value.slice(0, 10));

const choicesOf = (field: string): Option[] => {
  const fields = portal.modules.find((m) => m.id === 'appeals')?.fields as Array<{ key: string; options?: Option[] }>;
  return fields.find((f) => f.key === field)?.options as Option[];
};

type Field = { key: string; label: string; help?: string; type?: 'email' | 'tel' | 'date'; lines?: number; options?: Option[]; complete?: string };
const FORMS: Record<FormName, { title: string; intro: string; link: string; send: string; fields: Field[] }> = {
  grievance: {
    title: 'Raise a grievance',
    intro: 'Our grievance officer answers. You get a number by email to follow it with.',
    link: 'Raise a grievance',
    send: 'Send grievance',
    fields: [
      { key: 'name', label: 'Your name', complete: 'name' },
      { key: 'email', label: 'Email', type: 'email', complete: 'email' },
      { key: 'phone', label: 'Phone', type: 'tel', complete: 'tel' },
      { key: 'address', label: 'Address (optional)', lines: 2, complete: 'street-address' },
      { key: 'supportTicketRef', label: 'Support ticket (optional)', help: 'If you already wrote to support, the number of that ticket.' },
      { key: 'subject', label: 'Subject' },
      { key: 'description', label: 'What happened?', lines: 5 },
    ],
  },
  appeal: {
    title: 'Appeal a decision',
    intro: 'Tell us which decision is wrong and why. Somebody else looks at it and answers by email.',
    link: 'Appeal a decision',
    send: 'Send appeal',
    fields: [
      { key: 'appellantName', label: 'Your name', complete: 'name' },
      { key: 'appellantEmail', label: 'Email', type: 'email', complete: 'email' },
      { key: 'account', label: 'Account (optional)', help: 'The account, number or handle it is about.' },
      { key: 'subject', label: 'What are you appealing?' },
      { key: 'action', label: 'Kind of decision', options: choicesOf('action') },
      { key: 'actionDate', label: 'Decided on (optional)', type: 'date' },
      { key: 'reason', label: 'Reason', options: choicesOf('reason') },
      { key: 'message', label: 'Why should it change?', lines: 5, help: 'At most 1000 characters.' },
    ],
  },
  request: {
    title: 'Ask the legal team',
    intro: 'Say what you need. The answer comes by email.',
    link: 'Ask the legal team',
    send: 'Send request',
    fields: [
      { key: 'name', label: 'Your name', complete: 'name' },
      { key: 'email', label: 'Email', type: 'email', complete: 'email' },
      { key: 'kind', label: 'What is it about?' },
      { key: 'subject', label: 'What do you need?' },
      { key: 'neededBy', label: 'Needed by (optional)', type: 'date' },
      { key: 'description', label: 'Details', lines: 5 },
    ],
  },
  report: {
    title: 'Report content',
    intro: 'Tell us what should not be there. We look at every report.',
    link: 'Report content',
    send: 'Send report',
    fields: [
      { key: 'contentUrl', label: 'Address of the content', help: 'Open it and copy the address from your browser.' },
      { key: 'contentKind', label: 'What is it?' },
      { key: 'reason', label: 'What is wrong with it?' },
      { key: 'details', label: 'Tell us more', lines: 4 },
      { key: 'reporterName', label: 'Your name (optional)', complete: 'name' },
      { key: 'reporterEmail', label: 'Email (optional)', type: 'email', complete: 'email', help: 'We can only answer you with one.' },
    ],
  },
};

/** The choices the organization made itself, by form and field. */
const ownChoices = (name: FormName, centre: Centre): Record<string, Option[] | undefined> =>
  name === 'report' ? { contentKind: centre.reporting?.contentKinds, reason: centre.reporting?.reasons } : { kind: centre.requestKinds };

/** A form anyone can send. `website` is hidden from people: only robots fill it in. */
function OpenForm({ org, name, own }: Readonly<{ org: string; name: FormName; own: Record<string, Option[] | undefined> }>) {
  const { title, intro, send: sendLabel, fields } = FORMS[name];
  const { draft, errors, setErrors, put, text } = useDraft<Record<string, string>>(() =>
    Object.fromEntries([...fields.map((f): [string, string] => [f.key, (own[f.key] ?? f.options)?.[0]?.value ?? '']), ['website', '']]));
  const { busy, problem, send } = useSend<{ reference: string }>(`${apiOf(org)}/forms/${name}`);
  const [reference, setReference] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setErrors({});
    const sent = await send(draft);
    if ('answer' in sent) setReference(sent.answer.reference);
    else setErrors(sent.fields);
  };

  // Only a report of content can be sent without an address to answer.
  const answered = name !== 'report' || Boolean(draft.reporterEmail);
  if (reference !== null) {
    return (
      <Stack spacing={2}>
        <Typography variant="h1">{title}</Typography>
        <Alert severity="success">We have it.{reference && <> Your reference is <strong>{reference}</strong>.</>}{answered && ' A confirmation is on its way to your email.'}</Alert>
        <Link href={homeOf(org)}>Back</Link>
      </Stack>
    );
  }
  return (
    <Stack component="form" spacing={2} noValidate onSubmit={(e) => void submit(e)} aria-label={title}>
      <Typography variant="h1">{title}</Typography>
      <Typography variant="body2" color="text.secondary">{intro}</Typography>
      {fields.map((f) => {
        const options = own[f.key] ?? f.options;
        return (
          <Box key={f.key}>
            {text(f.key, f.label, {
              helperText: f.help,
              ...(f.type === 'date' ? DAY : { type: f.type, autoComplete: f.complete }),
              ...(f.lines ? { multiline: true, minRows: f.lines } : {}),
              ...(options ? { select: true, children: options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>) } : {}),
            })}
          </Box>
        );
      })}
      <Box aria-hidden sx={{ position: 'absolute', left: -9999, width: 1, height: 1, overflow: 'hidden' }}>
        <input type="text" name="website" tabIndex={-1} autoComplete="off" value={draft.website} onChange={(e) => put('website', e.target.value)} />
      </Box>
      {problem && <Alert severity="error">{problem}</Alert>}
      <Box><Button type="submit" variant="contained" disabled={busy}>{busy ? 'Sending…' : sendLabel}</Button></Box>
    </Stack>
  );
}

function PolicyText({ org, slug }: Readonly<{ org: string; slug: string }>) {
  const at = `${apiOf(org)}/policies/${encodeURIComponent(slug)}`;
  const { data: p, error } = useApi<Policy>(at);
  if (error) return <NotOpen error={error} />;
  if (!p) return <Loading />;
  const facts: Array<[string, string]> = [
    ['In force from', p.effectiveDate ? day(p.effectiveDate) : ''], ['Version', p.revision ?? ''], ['Last updated', day(p.updatedAt)],
  ];
  return (
    <PaperText paper={{ title: p.title, number: '', facts, content: p.content }}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', '@media print': { display: 'none' } }}>
        <Button href={`${at}/pdf`} variant="outlined" color="inherit">Download PDF</Button>
        <Button href={homeOf(org)} color="inherit">All policies</Button>
      </Stack>
    </PaperText>
  );
}

function Overview({ org, centre }: Readonly<{ org: string; centre: Centre }>) {
  const { policies, officer } = centre;
  const forms = (Object.keys(FORMS) as FormName[]).filter((f) => centre.forms[f]);
  return (
    <Stack spacing={4}>
      <Typography variant="h1">Legal</Typography>
      {policies.length > 0 && (
        <Box component="section" aria-label="Policies">
          <Typography variant="h2" sx={{ mb: 1 }}>Policies</Typography>
          <Stack component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {policies.map((p) => (
              <Box component="li" key={p.slug} sx={{ py: 1.5, borderTop: 1, borderColor: 'divider' }}>
                <Link href={`${homeOf(org)}/policies/${encodeURIComponent(p.slug)}`} sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{p.title}</Link>
                <Typography variant="body2" color="text.secondary">
                  {[p.category, p.effectiveDate ? `in force from ${day(p.effectiveDate)}` : `updated ${day(p.updatedAt)}`].filter(Boolean).join(' · ')}
                </Typography>
              </Box>
            ))}
          </Stack>
        </Box>
      )}
      {officer && (
        <Box component="section" aria-label="Grievance officer">
          <Typography variant="h2" sx={{ mb: 1.5 }}>Grievance officer</Typography>
          <KeyValues
            items={[
              ['Name', officer.name],
              ['Email', <Link key="email" href={`mailto:${officer.email}`}>{officer.email}</Link>],
              ['Phone', <Link key="phone" href={`tel:${officer.phone.replace(/[^\d+]/g, '')}`}>{officer.phone}</Link>],
              ['Address', officer.address],
            ]}
          />
        </Box>
      )}
      {forms.length > 0 && (
        <Stack component="section" aria-label="Write to us" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <Typography variant="h2">Write to us</Typography>
          {forms.map((f) => <Button key={f} href={`${homeOf(org)}/${f}`} variant="outlined" color="inherit">{FORMS[f].link}</Button>)}
        </Stack>
      )}
      {policies.length + forms.length === 0 && !officer && <Empty>Nothing is published here yet.</Empty>}
    </Stack>
  );
}

export function PublicCentre({ page }: Readonly<{ page: CentrePage }>) {
  const { data, error } = useApi<Centre>(apiOf(page.org));
  const inside = () => {
    if (error) return <NotOpen error={error} />;
    if (!data) return <Loading />;
    if (page.policy) return <PolicyText org={page.org} slug={page.policy} />;
    if (!page.form) return <Overview org={page.org} centre={data} />;
    return data.forms[page.form] ? <OpenForm org={page.org} name={page.form} own={ownChoices(page.form, data)} /> : <Alert severity="info">This page is not available.</Alert>;
  };
  return <PublicShell org={data?.org ?? null} home={homeOf(page.org)}>{inside()}</PublicShell>;
}
