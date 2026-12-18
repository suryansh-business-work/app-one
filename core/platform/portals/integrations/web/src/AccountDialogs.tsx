import { errorMessage, formatMoney, useApi } from '@dashapp/platform-ui';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { Alert, Box, Button, Chip, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { costPath, joinChannel, modelsPath, numberPath, setDefaultChannel, setModel, slackPath } from './api.ts';
import { Checks, ListDialog, Rows } from './LogDialogs.tsx';
import type { AiModel, Check, Connection, MessageCost, SlackWorkspace } from './types.ts';

type Props = Readonly<{ org: string; connection: Connection; onClose: () => void }>;
type Said = { ok: boolean; text: string } | null;

/** Runs one change at a time and keeps what it said. */
function useChange(reload: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Said>(null);
  async function change(id: string, text: string, what: () => Promise<unknown>) {
    setBusy(id);
    try {
      await what();
      setSaid({ ok: true, text });
      reload();
    } catch (err) {
      setSaid({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }
  const notice = said && (
    <Alert severity={said.ok ? 'success' : 'error'} onClose={() => setSaid(null)} sx={{ mb: 1 }}>
      {said.text}
    </Alert>
  );
  return { busy: busy !== null, change, notice };
}

/** What the Slack bot may do, and the channels it can post in: add it to one, or make one the default. */
export function SlackDialog({ org, connection, onClose }: Props) {
  const { data, error, loading, reload } = useApi<SlackWorkspace>(slackPath(org, connection.id));
  const { busy, change, notice } = useChange(reload);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase().replace(/^#/, '');
  const channels = (data?.channels ?? []).filter((c) => c.name.toLowerCase().includes(q));
  return (
    <ListDialog
      title={`Channels and permissions · ${connection.name}`}
      note={data ? `${data.bot} in ${data.team}` : undefined}
      error={error}
      loading={loading && !data}
      empty={null}
      onClose={onClose}
      actions={
        <Button onClick={reload} disabled={loading}>
          Refresh
        </Button>
      }
    >
      {notice}
      {data && (
        <>
          <Typography variant="subtitle2" component="h3">
            Permissions
          </Typography>
          <Rows>
            {data.permissions.map((p) => (
              <Stack component="li" key={p.scope} direction="row" sx={{ gap: 1, py: 0.5 }}>
                {p.granted ? (
                  <CheckCircleIcon color="success" fontSize="small" titleAccess="Granted" />
                ) : p.needed ? (
                  <WarningAmberIcon color="warning" fontSize="small" titleAccess="Missing" />
                ) : (
                  <InfoOutlinedIcon color="disabled" fontSize="small" titleAccess="Not granted" />
                )}
                <Typography variant="body2">
                  {p.what}{' '}
                  <Typography component="span" variant="body2" color="text.secondary">
                    {p.scope}
                  </Typography>
                </Typography>
              </Stack>
            ))}
          </Rows>
          {data.permissions.some((p) => !p.granted) && (
            <Typography variant="caption" color="text.secondary" component="p">
              Add a missing one in your Slack app under OAuth &amp; Permissions, then install the app again.
            </Typography>
          )}
          <Typography variant="subtitle2" component="h3" sx={{ mt: 2 }}>
            Channels
          </Typography>
          <TextField size="small" label="Find a channel" value={query} onChange={(e) => setQuery(e.target.value)} sx={{ my: 1 }} fullWidth />
          {channels.length === 0 && <Typography variant="body2">{data.channels.length === 0 ? 'The bot sees no channels.' : 'No such channel.'}</Typography>}
          <Rows>
            {channels.map((c) => (
              <Stack component="li" key={c.id} direction="row" sx={{ alignItems: 'center', gap: 1, py: 0.5, flexWrap: 'wrap' }}>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                    #{c.name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {[c.private ? 'Private' : 'Public', c.people !== null && `${c.people} ${c.people === 1 ? 'person' : 'people'}`, c.joined ? 'the bot is in it' : 'the bot is not in it'].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
                {data.defaultChannel === c.id || data.defaultChannel.replace(/^#/, '') === c.name ? (
                  <Chip size="small" label="Default" color="success" variant="outlined" />
                ) : c.joined ? (
                  <Button size="small" disabled={busy} aria-label={`Make #${c.name} the default`} onClick={() => void change(c.id, `Messages without a channel go to #${c.name}.`, () => setDefaultChannel(org, connection.id, c.id))}>
                    Make default
                  </Button>
                ) : (
                  <Button size="small" disabled={busy} aria-label={`Add the bot to #${c.name}`} onClick={() => void change(c.id, `The bot is in #${c.name} now.`, () => joinChannel(org, connection.id, c.id))}>
                    Add the bot
                  </Button>
                )}
              </Stack>
            ))}
          </Rows>
          {data.more && (
            <Typography variant="caption" color="text.secondary">
              There are more channels than shown here; type the name of another one when you send.
            </Typography>
          )}
        </>
      )}
    </ListDialog>
  );
}

/** How a WhatsApp number stands with WhatsApp, asked now. */
export function NumberDialog({ org, connection, onClose }: Props) {
  const { data, error, loading, reload } = useApi<{ checks: Check[] }>(numberPath(org, connection.id));
  return (
    <ListDialog
      title={`WhatsApp number · ${connection.name}`}
      error={error}
      loading={loading}
      empty={null}
      onClose={onClose}
      actions={
        <Button onClick={reload} disabled={loading}>
          Check again
        </Button>
      }
    >
      <Checks checks={data?.checks ?? []} />
    </ListDialog>
  );
}

const thousands = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
const dollars = (n: number) => `$${Number(n.toFixed(2))}`;

/** "200k tokens · $3 in, $15 out per million" as far as the provider tells it. */
const about = (m: AiModel) =>
  [m.reads !== null && `${thousands(m.reads)} tokens`, m.input !== null && m.output !== null && `${dollars(m.input)} in, ${dollars(m.output)} out per million tokens`].filter(Boolean).join(' · ');

/** The models the key can use, and the one that answers when a question names none. */
export function ModelsDialog({ org, connection, onClose }: Props) {
  const { data, error, loading, reload } = useApi<{ models: AiModel[]; current: string; known: boolean }>(modelsPath(org, connection.id));
  const { busy, change, notice } = useChange(reload);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const models = (data?.models ?? []).filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(q));
  return (
    <ListDialog
      title={`Models · ${connection.name}`}
      note="Read from the provider now. Prices and end dates show where the provider tells them."
      error={error}
      loading={loading && !data}
      empty={null}
      onClose={onClose}
    >
      {notice}
      {data && (
        <>
          {data.current && !data.known && (
            <Alert severity="warning" sx={{ mb: 1 }}>
              {data.current} is not in the provider&apos;s list: questions may fail. Choose another one.
            </Alert>
          )}
          <TextField size="small" label="Find a model" value={query} onChange={(e) => setQuery(e.target.value)} sx={{ my: 1 }} fullWidth />
          {models.length === 0 && <Typography variant="body2">No such model.</Typography>}
          <Rows>
            {models.map((m) => (
              <Stack component="li" key={m.id} direction="row" sx={{ alignItems: 'center', gap: 1, py: 0.5 }}>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                    {m.name || m.id}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" component="p">
                    {[m.name && m.name !== m.id && m.id, about(m)].filter(Boolean).join(' · ')}
                  </Typography>
                  {m.warning && (
                    <Typography variant="caption" color="warning.main" component="p">
                      {m.warning}
                    </Typography>
                  )}
                </Box>
                {m.id === data.current ? (
                  <Chip size="small" label="In use" color="success" variant="outlined" />
                ) : (
                  <Button size="small" disabled={busy} aria-label={`Use ${m.name || m.id}`} onClick={() => void change(m.id, `${m.name || m.id} answers from now on.`, () => setModel(org, connection.id, m.id))}>
                    Use
                  </Button>
                )}
              </Stack>
            ))}
          </Rows>
        </>
      )}
    </ListDialog>
  );
}

const KINDS: [string, string][] = [
  ['marketing', 'Marketing'],
  ['utility', 'Utility'],
  ['authentication', 'Sign-in code'],
  ['service', 'Answer within 24 hours'],
];

/** What so many WhatsApp messages cost, by the organization's own prices. */
export function CostDialog({ org, connection, onClose }: Props) {
  const [category, setCategory] = useState('marketing');
  const [to, setTo] = useState('');
  const [count, setCount] = useState('1000');
  const n = Number(count);
  const fine = Number.isInteger(n) && n > 0;
  const { data, error, loading } = useApi<MessageCost>(fine ? costPath(org, category, to.trim(), n) : null);
  return (
    <ListDialog title={`What messages cost · ${connection.name}`} note="Counted with the prices under Message prices." error={fine ? error : null} loading={fine && loading} empty={null} onClose={onClose}>
      <Stack spacing={1.5} sx={{ pt: 0.5 }}>
        <TextField select size="small" label="Kind" value={category} onChange={(e) => setCategory(e.target.value)}>
          {KINDS.map(([id, label]) => (
            <MenuItem key={id} value={id}>
              {label}
            </MenuItem>
          ))}
        </TextField>
        <TextField size="small" label="Country code or number" type="tel" value={to} onChange={(e) => setTo(e.target.value)} placeholder="91" helperText="Leave blank for the price that counts everywhere." />
        <TextField size="small" label="Messages" type="number" value={count} onChange={(e) => setCount(e.target.value)} error={!fine} helperText={fine ? undefined : 'A whole number, 1 or more.'} slotProps={{ htmlInput: { min: 1 } }} />
        {fine && data && !loading && (
          <Alert severity="info">
            {formatMoney(data.total, data.currency)} for {data.count}, at {data.price} each ({data.rate}).
          </Alert>
        )}
      </Stack>
    </ListDialog>
  );
}
