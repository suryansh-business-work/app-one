/** Switches a bot on or off from a list. A bot with problems says what to fix and stays off. */
import { errorMessage, notifyError, notifySuccess, useConfirm, usePortal, type FlowIssue } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import { useState } from 'react';
import { setBotStatus } from './api.ts';

type Props = Readonly<{ bot: { id: string; name: string; status: string }; onDone: () => void }>;

export function BotSwitch({ bot, onDone }: Props) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const live = bot.status === 'live';
  const change = async () => {
    const sure = await confirm(live
      ? { title: `Pause ${bot.name}?`, message: 'It stops answering and its runs end.', confirmLabel: 'Pause', destructive: true }
      : { title: `Switch ${bot.name} on?`, message: 'It answers real customers on its numbers from now on.', confirmLabel: 'Go live' });
    if (!sure) return;
    setBusy(true);
    try {
      await setBotStatus(org.slug, bot.id, live ? 'paused' : 'live');
      notifySuccess(live ? 'The bot is paused and its runs have ended.' : 'The bot is live.');
      onDone();
    } catch (err) {
      const issues = (err as { body?: { issues?: FlowIssue[] } | null }).body?.issues ?? [];
      notifyError([errorMessage(err), ...issues.slice(0, 3).map((i) => `${i.message}.`)].join(' '));
    } finally {
      setBusy(false);
    }
  };
  return <Button size="small" color="inherit" disabled={busy} onClick={() => void change()}>{live ? 'Pause' : 'Go live'}</Button>;
}
