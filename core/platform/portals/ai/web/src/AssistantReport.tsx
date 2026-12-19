/** How much the assistant is used, how often it helps, and what it costs. */
import { Card, DayBars, Stat, UrlTabs, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import { assistantPath, type Cost, type Ranked, type Report } from './assistantApi.ts';
import { OUTCOME } from './assistantParts.tsx';
import { Columns, count, DailyBars, Empty, Figures, GroupTable, Loaded, ms, pct, RangePage, Rows, usd, type Col } from './common.tsx';

const RANKED: Col<Ranked>[] = [
  { head: 'Times', num: true, cell: (r) => count(r.count) },
  { head: 'Did not work', num: true, cell: (r) => count(r.failed) },
];
function Ranking({ label, first, rows, failed = false }: Readonly<{ label: string; first: string; rows: Ranked[]; failed?: boolean }>) {
  const cols: Col<Ranked>[] = [{ head: first, cell: (r) => r.key }, ...RANKED.slice(0, failed ? 2 : 1)];
  return <Card title={label}><Rows label={label} rows={rows} cols={cols} id={(r) => r.key} empty="Nothing in this period." /></Card>;
}

function Overview({ days }: Readonly<{ days: number }>) {
  const { org } = usePortal();
  return (
    <Loaded<Report> path={assistantPath(org.slug, 'report', { days })}>
      {({ totals: t, ...r }) => (
        <Stack spacing={1.5}>
          <Figures>
            <Stat label="Questions" value={count(t.questions)} hint={`${count(t.people)} people, ${count(t.chats)} chats`} />
            <Stat label="Answered" value={pct(t.answeredShare)} hint={`${count(t.missing)} had no good answer`} />
            <Stat label="Helpful" value={count(t.liked)} hint={`${count(t.disliked)} not helpful`} />
            <Stat label="Stopped by the guard" value={count(t.blocked)} />
            <Stat label="Average time" value={ms(t.averageMs)} />
            <Stat label="Tokens" value={count(t.tokens)} />
            <Stat label="Articles nobody needed" value={count(t.unusedArticles)} hint="Published, and never used in an answer" />
          </Figures>
          <Card title="Questions per day">
            {t.questions === 0 ? <Empty>No questions in this period.</Empty> : (
              <DayBars
                label="Questions per day" height={120}
                bars={r.daily.map((d) => ({
                  key: d.date, text: `${d.date}: ${count(d.questions)} questions, ${count(d.answered)} answered`,
                  parts: [{ value: d.answered, color: 'success.main' }, { value: d.questions - d.answered, color: 'warning.main' }],
                }))}
              />
            )}
          </Card>
          <Columns>
            <Ranking label="How questions ended" first="Result" rows={r.outcomes.map((o) => ({ key: OUTCOME[o.key].label, count: o.count, failed: 0 }))} />
            <Ranking label="Who asks" first="Person" rows={r.byPerson} />
            <Ranking label="What it looks up" first="Tool" rows={r.byTool} failed />
            <Ranking label="Articles that help" first="Article" rows={r.byArticle} />
          </Columns>
        </Stack>
      )}
    </Loaded>
  );
}

const STEP: Record<string, string> = { 'assistant.answer': 'Answering', 'assistant.check': 'Checking answers' };

function Costs({ days }: Readonly<{ days: number }>) {
  const { org } = usePortal();
  return (
    <Loaded<Cost> path={assistantPath(org.slug, 'cost', { days })}>
      {(c) => (
        <Stack spacing={1.5}>
          {c.unpricedModels.length > 0 && <Alert severity="warning">{`No price is set for ${c.unpricedModels.join(', ')}, so the cost here is too low. Add it under Models.`}</Alert>}
          <Figures>
            <Stat label="Cost" value={usd(c.totals.costUsd)} hint={`Of ${usd(c.everything.costUsd)} for all AI`} />
            <Stat label="Calls" value={count(c.totals.calls)} hint={`${count(c.totals.failedCalls)} failed`} />
            <Stat label="Tokens" value={count(c.totals.totalTokens)} />
            <Stat label="Average time" value={ms(c.totals.avgDurationMs)} />
          </Figures>
          <Card title="Cost per day"><DailyBars days={c.daily} /></Card>
          <Columns>
            <Card title="By step"><GroupTable rows={c.byStep.map((g) => ({ ...g, name: STEP[g.key]! }))} label="By step" first="Step" /></Card>
            <Card title="By model"><GroupTable rows={c.byModel} label="By model" first="Model" /></Card>
          </Columns>
          <Card title="By person"><GroupTable rows={c.byPerson} label="By person" first="Person" /></Card>
        </Stack>
      )}
    </Loaded>
  );
}

export function AssistantReport({ title }: Readonly<{ title: string }>) {
  return (
    <RangePage title={title} description="How much the assistant is used, how often it helps, and what it costs." what="reports about the assistant">
      {(days) => (
        <UrlTabs
          label="Reports about the assistant"
          items={[{ value: 'overview', label: 'Overview', content: <Overview days={days} /> }, { value: 'cost', label: 'Cost', content: <Costs days={days} /> }]}
        />
      )}
    </RangePage>
  );
}
