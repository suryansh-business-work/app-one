/** Calls dashboard: each carrier's calls in a window (placed from the portal or by the AI agent) and the AI's speed. */
import { Card, formatMoney, KeyValues, SectionHeader, Stat, useApi, usePortal, orgCurrency } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { callStatsPath, type CallStats, type ProviderStats } from './api.ts';
import { count, DaysPicker, duration, Empty, Loading, ms, Problem } from './common.tsx';

/** Answered ÷ placed as a whole percent; null when nothing was placed. */
export const answerRate = (p: ProviderStats): number | null => (p.calls ? Math.round((p.answered / p.calls) * 100) : null);

function Carrier({ p }: Readonly<{ p: ProviderStats }>) {
  const rate = answerRate(p);
  const currency = p.currency || orgCurrency();
  return (
    <Card title={p.provider}>
      <KeyValues
        items={[
          ['Calls', count(p.calls)],
          ['Answered', `${count(p.answered)}${rate === null ? '' : ` (${rate}%)`}`],
          ['Busy, unanswered or failed', count(p.failed)],
          ['By the AI agent', count(p.ai_calls)],
          ['Talk time', duration(p.talk_seconds)],
          ['Cost', p.costed_calls ? formatMoney(p.cost, currency) : 'Not priced yet'],
          ['Average per answered call', p.avg_cost_per_call === null ? '—' : formatMoney(p.avg_cost_per_call, currency)],
        ]}
      />
    </Card>
  );
}

export function CallsDashboard({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [days, setDays] = useState(30);
  const { data, error, loading, reload } = useApi<CallStats>(callStatsPath(org.slug, days));
  const ai = data?.aiLatency;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Calls each carrier placed, from the portal or by the AI agent; calls rung from a phone cost the carrier nothing and are left out."
        actions={<DaysPicker value={days} options={[7, 30, 90]} onChange={setDays} />}
      />
      {error && <Problem error={error} retry={reload} />}
      {loading && !data && <Loading />}
      {data && (
        <>
          {data.providers.length === 0 ? (
            <Empty>No call was placed in the last {data.days} days.</Empty>
          ) : (
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' }, gap: 1.5 }}>
              {data.providers.map((p) => <Carrier key={p.provider} p={p} />)}
            </Box>
          )}
          <Card title="AI agent speed">
            {ai && ai.turns > 0 ? (
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(5, 1fr)' }, gap: 1.5 }}>
                <Stat label="Turns" value={count(ai.turns)} />
                <Stat label="Speech to text" value={ms(ai.avg_stt_ms)} hint="Average" />
                <Stat label="First token" value={ms(ai.avg_llm_first_token_ms)} hint="Average" />
                <Stat label="Whole turn" value={ms(ai.avg_total_ms)} hint="Average" />
                <Stat label="Whole turn, 95th percentile" value={ms(ai.p95_total_ms)} hint="95 of 100 turns were this fast or faster" />
              </Box>
            ) : (
              <Empty>No AI call turns in this period.</Empty>
            )}
          </Card>
        </>
      )}
    </Stack>
  );
}
