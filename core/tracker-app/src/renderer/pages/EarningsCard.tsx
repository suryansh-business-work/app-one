import { Stack, Typography } from '@mui/material';
import { useCallback } from 'react';
import { t } from '../../shared/texts.ts';
import { clockTime } from '../../shared/time.ts';
import { useApp, useCall, useLoad } from '../bridge.tsx';
import { moneyOf } from '../format.ts';
import { Facts, Section } from '../kit/layout.tsx';

/**
 * What the worked hours are worth, as the server counts it. Nothing at all when the organization does not use this, or while
 * nobody knows. Asked again each time something was sent.
 */
export function EarningsCard() {
  const { lastSentAt } = useApp();
  const call = useCall();
  const { data } = useLoad(useCallback(() => call('earnings'), [call]), lastSentAt ?? 0);
  if (data === null || data.rate === null) return null;
  const { currency, rate, today, month } = data;
  const line = ({ amount, workedMs }: typeof today) => `${moneyOf(amount, currency)} · ${clockTime(workedMs)}`;
  return (
    <Section title={t('earnings.title')}>
      <Stack spacing={2}>
        <Facts items={[{ label: t('earnings.today'), value: line(today) }, { label: t('earnings.month'), value: line(month) }]} />
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('earnings.text', { rate: moneyOf(rate, currency) })}</Typography>
      </Stack>
    </Section>
  );
}
