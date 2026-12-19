/** Every bot of the organization: what it did, what keeps it from going live, copies and deletes, and the way into the builder. */
import {
  check, DataTable, FormDialog, notifyError, notifySuccess, Problem, Loading, SectionHeader, StatusChip, useApi, useConfirm, usePortal, z, errorMessage, type DataColumn,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { createBot, deleteBot, duplicateBot, paths, type Bot, type BusinessNumber } from './api.ts';
import { BotSwitch } from './BotSwitch.tsx';
import { BotBuilder } from './Builder.tsx';
import { BotChip, numberName, NumbersInput, str, tags, useIsAdmin } from './common.tsx';
import { StartDialog } from './StartDialog.tsx';

const newBot = z.object({ name: z.string().trim().min(1, 'Name the bot.').max(200, 'Use 200 characters at most.') });

function NewBotDialog({ numbers, onDone, onClose }: Readonly<{ numbers: BusinessNumber[]; onDone: (id: string) => void; onClose: () => void }>) {
  const { org } = usePortal();
  const [form, setForm] = useState({ name: '', description: '', numbers: numbers.length === 1 ? [str(numbers[0]!.values.number)] : [] });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="New bot" submitLabel="Create" onClose={onClose} onFieldErrors={setErrors}
      description="It starts as a draft with a small conversation you can change. It answers nobody until you switch it on."
      onSubmit={async () => {
        const c = check(newBot, form);
        setErrors(c.errors);
        if (!c.ok) return;
        const bot = await createBot(org.slug, { ...form, name: c.value.name });
        onDone(bot.id);
      }}
    >
      <TextField size="small" label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={!!errors.name} helperText={errors.name} required />
      <TextField size="small" label="What it is for" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} multiline minRows={2} />
      <NumbersInput label="Answers on" all={numbers} value={form.numbers} onChange={(v) => setForm({ ...form, numbers: v })} error={errors.numbers} help="You can choose the numbers later too." />
    </FormDialog>
  );
}

function BotList({ title, onOpen }: Readonly<{ title: string; onOpen: (id: string) => void }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const confirm = useConfirm();
  const { data, error, reload } = useApi<{ items: Bot[] }>(paths.bots(org.slug));
  const numbers = useApi<{ items: BusinessNumber[] }>(paths.numbers(org.slug)).data?.items ?? [];
  const [creating, setCreating] = useState(false);
  const [starting, setStarting] = useState<Bot | null>(null);

  const act = async (what: () => Promise<unknown>, done: string) => {
    try {
      await what();
      notifySuccess(done);
      reload();
    } catch (err) {
      notifyError(errorMessage(err));
    }
  };
  const remove = async (b: Bot) => {
    const sure = await confirm({ title: `Delete ${str(b.values.name)}?`, message: 'It stops answering and its runs end. What it did stays in the history.', confirmLabel: 'Delete', destructive: true });
    if (sure) await act(() => deleteBot(org.slug, b.id), 'The bot is deleted.');
  };

  const columns: DataColumn<Bot>[] = [
    {
      field: 'values.name', header: 'Bot', hideable: false, minWidth: 180,
      render: (b) => (
        <>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{str(b.values.name)}</Typography>
          {str(b.values.description) && <Typography variant="caption" color="text.secondary">{str(b.values.description)}</Typography>}
        </>
      ),
    },
    {
      field: 'values.status', header: 'Status', type: 'enum', options: [{ value: 'draft', label: 'Draft' }, { value: 'live', label: 'Live' }, { value: 'paused', label: 'Paused' }],
      render: (b) => (
        <Stack direction="row" sx={{ gap: 0.5 }}>
          <BotChip status={str(b.values.status)} />
          {b.values.testMode === true && <StatusChip label="Test" tone="info" />}
        </Stack>
      ),
    },
    { field: 'numbers', header: 'Numbers', value: (b) => tags(b.values.numbers).map((n) => numberName(n, numbers)).join(', ') },
    { field: 'keywords', header: 'Trigger words', value: (b) => tags(b.values.keywords).join(', ') },
    { field: 'issues', header: 'Problems', type: 'number', align: 'right' },
    { field: 'stats.runs', header: 'Runs', type: 'number', align: 'right' },
    { field: 'stats.active', header: 'Going on', type: 'number', align: 'right' },
    { field: 'stats.failed', header: 'Failed', type: 'number', align: 'right', hidden: true },
    { field: 'stats.lastAt', header: 'Last run', type: 'datetime' },
    {
      field: 'actions', header: 'Actions', type: 'actions',
      render: (b) => (
        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
          {b.values.status === 'live' && <Button size="small" color="inherit" onClick={() => setStarting(b)}>Start for a contact</Button>}
          {admin && <BotSwitch bot={{ id: b.id, name: str(b.values.name), status: str(b.values.status) }} onDone={reload} />}
          {admin && <Button size="small" color="inherit" onClick={() => void act(() => duplicateBot(org.slug, b.id), 'A copy is made as a draft.')}>Duplicate</Button>}
          {admin && <Button size="small" color="error" onClick={() => void remove(b)}>Delete</Button>}
        </Stack>
      ),
    },
  ];

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="Chat bots that answer customers on WhatsApp: draw the conversation, test it, then switch it on."
        actions={admin && <Button size="small" variant="contained" onClick={() => setCreating(true)}>New bot</Button>}
      />
      {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : (
        <DataTable<Bot>
          tableId="agents.bots" ariaLabel="Bots" columns={columns} rows={data.items} getRowId={(b) => b.id} rowLabel={(b) => str(b.values.name)}
          onRowClick={(b) => onOpen(b.id)} emptyText="No bots yet. Make one to answer customers by itself."
        />
      )}
      {creating && <NewBotDialog numbers={numbers} onClose={() => setCreating(false)} onDone={onOpen} />}
      {starting && <StartDialog bot={starting} onClose={() => setStarting(null)} />}
    </Stack>
  );
}

/** The list, or the builder of the bot in the address (`?bot=`). */
export function Bots({ title }: Readonly<{ title: string }>) {
  const [params, setParams] = useSearchParams();
  const open = params.get('bot');
  if (open) return <BotBuilder key={open} id={open} onBack={() => setParams({})} />;
  return <BotList title={title} onOpen={(id) => setParams({ bot: id })} />;
}
