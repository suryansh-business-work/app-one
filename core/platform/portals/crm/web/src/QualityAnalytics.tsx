/** Lead quality analytics: scores by type and band, the best leads, cities, the weekly trend and missing evidence. */
import { Card, SectionHeader, Stat, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { crmPath, filterQuery, fixed, type QualityAnalytics as Analytics } from './api.ts';
import { Bars, Empty, LeadTypeSelect, Loading, Problem, QualificationChip } from './common.tsx';

const RESEARCH: Record<string, string> = { new: 'New', added: 'Added', rejected: 'Rejected', duplicate: 'Duplicate' };

export function QualityAnalytics({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [type, setType] = useState('');
  const answer = useApi<Analytics>(`${crmPath(org.slug)}/quality/analytics${filterQuery({ type })}`);
  const a = answer.data;

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Scores come from each lead type's published scoring model and the evidence recorded on the lead." actions={<LeadTypeSelect all value={type} onChange={setType} />} />
      {answer.error && !a && <Problem error={answer.error} retry={answer.reload} />}
      {answer.loading && !a && <Loading />}
      {a && a.totals.total === 0 && <Empty>No leads yet.</Empty>}
      {a && a.totals.total > 0 && (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 1.5 }}>
            <Stat label="Leads" value={a.totals.total} />
            <Stat label="Scored" value={a.totals.scored} />
            <Stat label="Average score" value={fixed(a.totals.averageScore)} />
            <Stat label="Qualified" value={a.totals.qualified} />
            <Stat label="Not qualified" value={a.totals.notQualified} />
            <Stat label="Pending verification" value={a.totals.pendingVerification} />
            <Stat label="Duplicates" value={a.duplicateLeads} hint="Share a phone, email or website" />
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
            {a.byType.map((t) => (
              <Card key={t.leadType} title={`${t.label} · ${t.total} leads`}>
                <Bars label={`${t.label} score distribution`} rows={t.distribution.map((s) => ({ key: s.key, label: s.key, count: s.count }))} />
              </Card>
            ))}
            <Card title="Missing evidence">
              <Bars label="Missing evidence" rows={a.missingEvidence.map((m) => ({ key: m.criterion, label: m.criterion, count: m.leads }))} />
            </Card>
            <Card title="Research queue">
              <Bars label="Research queue" rows={a.researchQueue.map((r) => ({ key: r.status, label: RESEARCH[r.status] ?? r.status, count: r.count }))} />
            </Card>
          </Box>
          <Card title="Top leads">
            {a.topLeads.length === 0 ? <Empty>No scored leads yet.</Empty> : (
              <Table size="small" aria-label="Top leads">
                <TableHead>
                  <TableRow>
                    <TableCell>Lead</TableCell>
                    <TableCell>City</TableCell>
                    <TableCell align="right">Score</TableCell>
                    <TableCell>Band</TableCell>
                    <TableCell>Qualification</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {a.topLeads.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell><Link component={RouterLink} to={`/o/${encodeURIComponent(org.slug)}/pipeline?lead=${encodeURIComponent(l.id)}`}>{l.name}</Link></TableCell>
                      <TableCell>{l.city || '—'}</TableCell>
                      <TableCell align="right">{fixed(l.score)}</TableCell>
                      <TableCell>{l.classification || '—'}</TableCell>
                      <TableCell><QualificationChip value={l.qualification} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
            <Card title="Cities">
              <Table size="small" aria-label="Cities">
                <TableBody>
                  {a.cities.map((c) => (
                    <TableRow key={c.city}><TableCell>{c.city || 'Not set'}</TableCell><TableCell align="right">{c.leads} leads</TableCell><TableCell align="right">avg {fixed(c.averageScore)}</TableCell></TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
            <Card title="Conversion by band">
              <Table size="small" aria-label="Conversion by band">
                <TableBody>
                  {a.conversion.map((c) => (
                    <TableRow key={c.label}><TableCell>{c.label || 'Not scored'}</TableCell><TableCell align="right">{c.won}/{c.leads} won</TableCell><TableCell align="right">{c.conversionRate === null ? '—' : `${fixed(c.conversionRate)}%`}</TableCell></TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </Box>
          <Card title="Weekly trend">
            <Bars label="Leads added per week" rows={a.trend.map((w) => ({ key: w.week, label: `${w.week} (avg ${fixed(w.averageScore)})`, count: w.leads }))} />
          </Card>
        </>
      )}
    </Stack>
  );
}
