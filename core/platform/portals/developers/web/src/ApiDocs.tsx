/**
 * API docs: how to call the organization's portals (sign-in, errors, paging, events) and every endpoint with its
 * parameters, a curl to copy, a sample answer and a live Try it.
 */
import { Card, CodeBlock, SectionHeader, usePortal } from '@dashapp/platform-ui';
import ExpandMore from '@mui/icons-material/ExpandMore';
import PlayArrow from '@mui/icons-material/PlayArrow';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { API_ENDPOINTS, buildBody, buildCurl, buildPath, GROUPS, KEY_HEADER, type ApiEndpoint } from './apiReference.ts';

const METHOD_COLOR: Record<ApiEndpoint['method'], 'success' | 'primary' | 'warning' | 'error'> = { GET: 'success', POST: 'primary', PUT: 'warning', DELETE: 'error' };
const AUTH_LABEL: Record<ApiEndpoint['auth'], string> = { session: 'Signed in', key: 'API key', mcp: 'MCP token', none: 'Open' };

const origin = () => window.location.origin;

export function ApiDocs({ title }: Readonly<{ title: string }>) {
  const [apiKey, setApiKey] = useState('');
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Every portal of the organization answers the same JSON API on its own address. Try any call from here." />
      <Card title="Getting started">
        <Stack spacing={1} component="div">
          <Typography variant="body2"><b>Signing in.</b> Calls carry the sign-in cookie of app.dashapp.cloud; without it they answer 401 with a <code>login</code> link. Calls made with an API key send it in the <code>{KEY_HEADER}</code> header (or <code>Authorization: Bearer</code>).</Typography>
          <Typography variant="body2"><b>Writes.</b> POST, PUT and DELETE need the header <code>x-portal-request: 1</code>, and are refused from other sites. JSON bodies are at most 256 KB, uploads 25 MB.</Typography>
          <Typography variant="body2"><b>Errors.</b> <code>{'{ "error": "message", "fields": { "key": "message" } }'}</code> with 400, 401, 403, 404, 409 (a stale version, with <code>current</code>) or 422 (field errors).</Typography>
          <Typography variant="body2"><b>Paging.</b> Lists take <code>page</code> (from 1) and <code>pageSize</code> (10, 25, 50 or 100) and answer <code>total</code>.</Typography>
          <Typography variant="body2"><b>Events.</b> Every change is also an event <code>{'<portal>.<module>.<created|updated|deleted|restored>'}</code> with <code>{'{ id, title, values, changed, source }'}</code>; webhooks receive them.</Typography>
        </Stack>
      </Card>
      <TextField
        size="small" type="password" label="API key" placeholder="dk_live_…" value={apiKey} onChange={(e) => setApiKey(e.target.value)}
        helperText="Used by the examples and Try it of calls made with a key. Never stored." sx={{ maxWidth: 480 }}
      />
      {GROUPS.map((group) => (
        <Stack key={group} spacing={1}>
          <Typography variant="h2" component="h2">{group}</Typography>
          {API_ENDPOINTS.filter((e) => e.group === group).map((e) => <Endpoint key={e.id} endpoint={e} apiKey={apiKey} />)}
        </Stack>
      ))}
    </Stack>
  );
}

function Endpoint({ endpoint, apiKey }: Readonly<{ endpoint: ApiEndpoint; apiKey: string }>) {
  const { org } = usePortal();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(endpoint.params.map((p) => [p.name, p.name === 'org' ? org.slug : (p.example ?? '')])),
  );
  return (
    <Accordion disableGutters variant="outlined" slotProps={{ transition: { unmountOnExit: true } }}>
      <AccordionSummary expandIcon={<ExpandMore />} aria-label={`${endpoint.method} ${endpoint.path}`}>
        <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', minWidth: 0, flexWrap: 'wrap' }}>
          <Chip size="small" color={METHOD_COLOR[endpoint.method]} label={endpoint.method} sx={{ fontWeight: 700 }} />
          <Typography sx={{ fontFamily: 'monospace', fontSize: 13 }}>{endpoint.path}</Typography>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{endpoint.title}</Typography>
          <Chip size="small" variant="outlined" label={AUTH_LABEL[endpoint.auth]} />
        </Stack>
      </AccordionSummary>
      <AccordionDetails>
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">{endpoint.description}</Typography>
          {endpoint.params.length > 0 && (
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {endpoint.params.map((p) => (
                <Typography key={p.name} component="li" variant="body2">
                  <code>{p.name}</code> ({p.where}{p.required ? ', required' : ''}): {p.description}
                </Typography>
              ))}
            </Box>
          )}
          <CodeBlock label="Example" text={buildCurl(endpoint, values, origin(), apiKey)} />
          <CodeBlock label="Sample response" text={endpoint.sampleResponse} />
          {endpoint.tryable && (
            <>
              <Divider />
              <TryIt endpoint={endpoint} apiKey={apiKey} values={values} onValues={setValues} />
            </>
          )}
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
}

type TryProps = Readonly<{ endpoint: ApiEndpoint; apiKey: string; values: Record<string, string>; onValues: (v: Record<string, string>) => void }>;

/** Fill in the parameters and send the real request; the answer shows with its status. */
export function TryIt({ endpoint, apiKey, values, onValues }: TryProps) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<number | null>(null);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const missing = endpoint.params.some((p) => p.required && !values[p.name]?.trim());
  const needsKey = endpoint.auth === 'key' && !apiKey.trim();

  const run = async () => {
    setError(null);
    setStatus(null);
    setAnswer('');
    let body: Record<string, unknown> | null;
    try {
      body = buildBody(endpoint, values);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The body is not valid JSON.');
      return;
    }
    setBusy(true);
    try {
      const headers: Record<string, string> = { accept: 'application/json' };
      if (endpoint.auth === 'key') headers[KEY_HEADER] = apiKey.trim();
      if (endpoint.method !== 'GET') headers['x-portal-request'] = '1';
      if (body) headers['content-type'] = 'application/json';
      const res = await fetch(buildPath(endpoint, values), { method: endpoint.method, headers, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined });
      setStatus(res.status);
      setAnswer(res.status === 204 ? '' : await res.text());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The request failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={1.25}>
      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>Try it</Typography>
      {endpoint.params.map((p) => (
        <TextField
          key={p.name} size="small" fullWidth required={p.required} label={`${p.name} (${p.where})`} value={values[p.name] ?? ''}
          multiline={p.where === 'body'} minRows={p.where === 'body' ? 2 : undefined}
          onChange={(e) => onValues({ ...values, [p.name]: e.target.value })}
        />
      ))}
      <Button variant="contained" color="inherit" startIcon={<PlayArrow />} onClick={() => void run()} disabled={busy || missing || needsKey} sx={{ alignSelf: 'flex-start' }}>
        {busy ? 'Sending…' : 'Send request'}
      </Button>
      {needsKey && <Typography variant="caption" color="text.secondary">Enter an API key above to try this call.</Typography>}
      {endpoint.method !== 'GET' && <Typography variant="caption" color="text.secondary">This changes real data in this organization.</Typography>}
      {error && <Alert severity="error">{error}</Alert>}
      {status !== null && (
        <Box>
          <Typography variant="caption" sx={{ fontWeight: 700, color: status < 400 ? 'success.main' : 'error.main' }}>Status {status}</Typography>
          {answer && <CodeBlock label="Response" text={answer} />}
        </Box>
      )}
    </Stack>
  );
}
