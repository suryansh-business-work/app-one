import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';
import { yupResolver } from '@hookform/resolvers/yup';
import { useCallback, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { Claim, Settings } from '../../shared/api.ts';
import { forms } from '../../shared/commands.ts';
import { t } from '../../shared/texts.ts';
import { addDays } from '../../shared/time.ts';
import { useApp, useCall, useLoad } from '../bridge.tsx';
import { shortDay } from '../format.ts';
import { ConfirmDialog } from '../kit/ConfirmDialog.tsx';
import { Field, useSubmit } from '../kit/form.tsx';
import { Empty, ErrorLine, Loading, Page, Section } from '../kit/layout.tsx';
import { ProjectFields } from './ProjectFields.tsx';

/** Time away from the computer: a claim that counts once somebody approved it. */
export function OffComputer() {
  const { settings } = useApp();
  const call = useCall();
  const claims = useLoad(useCallback(() => call('claims.list'), [call]));
  const rules = settings!.offComputer;
  return (
    <Page title={t('nav.away')} text={t('away.text')}>
      {rules.enabled ? <Section title={t('away.add')}><ClaimForm rules={rules} onSent={claims.reload} /></Section> : <Alert severity="info">{t('away.off')}</Alert>}
      <Section title={t('away.list')}>
        <Loading from={claims}>{(list) => (list.length > 0 ? <Claims claims={list} reasons={rules.reasons} onChange={claims.reload} /> : <Empty text={t('away.none')} />)}</Loading>
      </Section>
    </Page>
  );
}

type Rules = Settings['offComputer'];

function ClaimForm({ rules: { maxDaysBack, reasons }, onSent }: Readonly<{ rules: Rules; onSent: () => void }>) {
  const { today } = useApp();
  const call = useCall();
  const last = today!.day;
  const first = addDays(last, -maxDaysBack);
  /** One id for one claim: a second try after a lost answer does not make a second claim. */
  const [id, setId] = useState(() => crypto.randomUUID());
  const [sent, setSent] = useState(false);
  const form = useForm({
    resolver: yupResolver(forms.claim(first, last, shortDay(first), shortDay(last))), mode: 'onTouched',
    // An empty number field: the schema turns what is typed into a number.
    defaultValues: { day: last, from: '', minutes: '' as unknown as number, reason: '', project: '', task: '', note: '' },
  });
  const { onSubmit, error, busy } = useSubmit(form, async ({ project, task, ...claim }) => {
    setSent(false);
    await call('claims.add', { id, ...claim, project: project || null, task: task || null });
    setId(crypto.randomUUID());
    form.reset();
    setSent(true);
    onSent();
  });
  return (
    <Stack component="form" noValidate spacing={2.5} onSubmit={(event) => void onSubmit(event)} sx={{ maxWidth: 560 }}>
      <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <Field form={form} name="day" type="date" label={t('away.day')} input={{ min: first, max: last }} />
        <Field form={form} name="from" label={t('away.from')} hint={t('away.optional')} placeholder="14:30" autoComplete="off" />
        <Field form={form} name="minutes" label={t('away.minutes')} autoComplete="off" input={{ inputMode: 'numeric' }} />
      </Box>
      <Field form={form} name="reason" label={t('away.reason')} options={[{ value: '', label: '' }, ...reasons]} />
      <ProjectFields form={form} />
      <Field form={form} name="note" label={t('away.note')} multiline minRows={2} maxRows={6} />
      <ErrorLine text={error} />
      <Box role="status">{sent && <Alert severity="success">{t('away.sent')}</Alert>}</Box>
      <Box><Button type="submit" variant="contained" loading={busy}>{t('away.send')}</Button></Box>
    </Stack>
  );
}

const COLORS: Readonly<Record<Claim['status'], string>> = { pending: 'warning.main', approved: 'success.main', rejected: 'error.main', withdrawn: 'text.secondary' };

const withdraw = ({ minutes, day }: Claim) => t('away.withdrawOne', { minutes, day: shortDay(day) });

function Claims({ claims, reasons, onChange }: Readonly<{ claims: readonly Claim[]; reasons: Rules['reasons']; onChange: () => void }>) {
  const call = useCall();
  const [asked, setAsked] = useState<Claim | null>(null);
  const reasonOf = (value: string) => reasons.find((reason) => reason.value === value)?.label ?? value;
  return (
    <>
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1.5 }}>
        {claims.map((claim) => (
          <Paper component="li" key={claim.id} variant="outlined" sx={{ p: 2, display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-start', justifyContent: 'space-between' }}>
            <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
              <Typography sx={{ fontWeight: 600 }}>{[shortDay(claim.day), claim.from, t('away.length', { minutes: claim.minutes })].filter(Boolean).join(' · ')}</Typography>
              <Typography variant="body2">{[reasonOf(claim.reason), claim.projectName, claim.taskTitle, claim.note].filter(Boolean).join(' · ')}</Typography>
              <Typography variant="body2" sx={{ fontWeight: 600, color: COLORS[claim.status] }}>{t(`away.status.${claim.status}`)}</Typography>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>{[claim.decidedBy, claim.decisionNote].filter(Boolean).join(': ')}</Typography>
            </Box>
            {claim.status === 'pending' && <Button size="small" aria-label={withdraw(claim)} onClick={() => setAsked(claim)}>{t('away.withdraw')}</Button>}
          </Paper>
        ))}
      </Box>
      {asked && (
        <ConfirmDialog
          title={t('away.withdrawAsk')} text={withdraw(asked)} action={t('away.withdraw')} onClose={() => setAsked(null)}
          onConfirm={async () => {
            await call('claims.withdraw', { id: asked.id });
            onChange();
          }}
        />
      )}
    </>
  );
}
