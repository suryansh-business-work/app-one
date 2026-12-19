/** The steps an automation flow is built from, per channel: their names, exits, card lines and settings forms. */
import type { FlowExit, FlowGraph, FlowKind, FlowNode } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import type { ReactNode } from 'react';

export type Channel = 'whatsapp' | 'email';

const ALL: Array<FlowKind & { channels: Channel[] }> = [
  { kind: 'trigger', label: 'Start', description: 'What starts the flow: a message coming in, or starting it by hand.', single: true, channels: ['whatsapp', 'email'] },
  { kind: 'send_text', label: 'Send a message', description: 'Sends a WhatsApp message. {{ contact.name }} and other variables are filled in.', channels: ['whatsapp'] },
  { kind: 'send_whatsapp', label: 'Send a template', description: 'Sends an approved WhatsApp template.', channels: ['whatsapp'] },
  { kind: 'send_email', label: 'Send an email', description: 'Sends an email you write here. {{ contact.name }} and other variables are filled in.', channels: ['email'] },
  { kind: 'ai_compose', label: 'AI writes', description: 'The model writes text from your instruction into a variable.', channels: ['whatsapp', 'email'] },
  { kind: 'ai_classify', label: 'AI sorts', description: 'The model picks one of your labels for the message; each label is an exit.', channels: ['whatsapp', 'email'] },
  { kind: 'keyword_router', label: 'Keyword menu', description: 'Goes one way per set of keywords the message contains.', channels: ['whatsapp'] },
  { kind: 'condition', label: 'Check', description: 'Goes Yes or No on a variable.', channels: ['whatsapp', 'email'] },
  { kind: 'wait_for_reply', label: 'Wait for a reply', description: 'Waits for the contact to answer, or gives up after a time.', channels: ['whatsapp'] },
  { kind: 'delay', label: 'Wait', description: 'Waits a while before the next step.', channels: ['whatsapp', 'email'] },
  { kind: 'set_variable', label: 'Set a variable', description: 'Keeps a value for later steps.', channels: ['whatsapp', 'email'] },
  { kind: 'http_request', label: 'Call a web address', description: 'Calls an https:// address, e.g. to save the contact elsewhere.', channels: ['whatsapp', 'email'] },
  { kind: 'handover', label: 'Hand over to a person', description: 'Ends the automation; a person answers from here.', channels: ['whatsapp'] },
];

export const kindsFor = (channel: Channel): FlowKind[] =>
  ALL.filter((k) => k.channels.includes(channel)).map(({ kind, label, description, single }) => ({ kind, label, description, single }));

export const TRIGGERS: Record<Channel, Array<[string, string]>> = {
  whatsapp: [['inbound-message', 'A message comes in'], ['manual', 'Started by hand']],
  email: [['inbound-email', 'An email comes in'], ['manual', 'Started by hand']],
};

export const OPERATORS: Array<[string, string]> = [
  ['contains', 'contains'], ['equals', 'is'], ['starts_with', 'starts with'], ['matches', 'is one of (a|b)'], ['is_empty', 'is empty'], ['not_empty', 'is not empty'],
];

const text = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
/** A list setting: an array, or one text with an item per line. */
export const lines = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(text) : text(v).split('\n').map((l) => l.trim()).filter(Boolean);

/** The exits of a step, as the server names them. */
export function exitsOf(node: FlowNode): FlowExit[] {
  const c = node.config ?? {};
  switch (node.kind) {
    case 'condition': return [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }];
    case 'wait_for_reply': return [{ id: 'reply', label: 'Reply' }, { id: 'timeout', label: 'No reply' }];
    case 'ai_classify': return [...lines(c.labels).map((l, i) => ({ id: `label:${i}`, label: l || `Label ${i + 1}` })), { id: 'other', label: 'Other' }];
    case 'keyword_router': return [...lines(c.routes).map((r, i) => ({ id: `route:${i}`, label: r || `Route ${i + 1}` })), { id: 'other', label: 'Other' }];
    case 'handover': return [];
    default: return [{ id: 'next', label: 'Next' }];
  }
}

/** The line a step's card shows. */
export function summaryOf(node: FlowNode): string {
  const c = node.config ?? {};
  switch (node.kind) {
    case 'trigger': return 'Start';
    case 'send_text': return text(c.text);
    case 'send_email': return text(c.subject) || text(c.template);
    case 'send_whatsapp': return text(c.template);
    case 'ai_compose': return text(c.output) ? `→ ${text(c.output)}` : text(c.instruction);
    case 'ai_classify': return lines(c.labels).join(' / ');
    case 'keyword_router': return `${lines(c.routes).length} routes`;
    case 'condition': return [text(c.variable), text(c.operator), text(c.value)].filter(Boolean).join(' ');
    case 'wait_for_reply': return text(c.timeoutHours) ? `up to ${text(c.timeoutHours)} h` : '';
    case 'delay': return [text(c.amount), text(c.unit)].filter(Boolean).join(' ');
    case 'set_variable': return text(c.name);
    case 'http_request': return [text(c.method), text(c.url)].filter(Boolean).join(' ');
    case 'handover': return 'A person takes over';
    default: return '';
  }
}

/** A new flow: just its start step. */
export const starter = (): FlowGraph => ({ nodes: [{ id: 'start', kind: 'trigger', x: 20, y: 20, config: {} }], edges: [] });

/** A flow's stored graph, or a fresh one when it has none or it cannot be read. */
export function parseGraph(raw: unknown): FlowGraph {
  if (typeof raw !== 'string' || !raw.trim()) return starter();
  try {
    const g = JSON.parse(raw) as Partial<FlowGraph>;
    return { nodes: Array.isArray(g.nodes) ? g.nodes : [], edges: Array.isArray(g.edges) ? g.edges : [] };
  } catch {
    return starter();
  }
}

/** The settings form of one step. */
export function Inspector({ node, trigger, update }: Readonly<{ node: FlowNode; trigger: string; update: (config: Record<string, unknown>) => void }>): ReactNode {
  const c = node.config ?? {};
  const field = (key: string, label: string, opts: { rows?: number; help?: string; select?: Array<[string, string]> } = {}) => (
    <TextField
      key={key}
      label={label}
      size="small"
      value={text(c[key])}
      onChange={(e) => update({ ...c, [key]: e.target.value })}
      multiline={!!opts.rows && !opts.select}
      minRows={opts.select ? undefined : opts.rows}
      helperText={opts.help}
      select={!!opts.select}
    >
      {opts.select?.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
    </TextField>
  );
  const output = field('output', 'Save the result as', { help: 'A variable name: letters, numbers, underscores.' });
  const fields: Record<string, ReactNode[]> = {
    trigger: trigger === 'inbound-email' ? [field('mailbox', 'Mailbox', { help: 'The address the flow listens on.' })] : [],
    send_text: [field('text', 'Message', { rows: 3, help: 'Use {{ contact.name }}, {{ message }} or your own variables.' })],
    send_whatsapp: [field('template', 'WhatsApp template')],
    send_email: [
      field('subject', 'Subject'),
      field('text', 'Text', { rows: 5, help: 'Use {{ contact.name }}, {{ message }} or your own variables.' }),
      field('template', 'Email template', { help: 'For test runs only: a template cannot be sent from a flow yet, so write a subject and a text.' }),
    ],
    ai_compose: [field('instruction', 'Tell the model what to write', { rows: 3 }), output],
    ai_classify: [field('instruction', 'What to sort by', { rows: 2 }), field('labels', 'Labels', { rows: 3, help: 'One per line, at least two.' }), output],
    keyword_router: [field('routes', 'Routes', { rows: 3, help: 'One route per line; its keywords separated by commas.' })],
    condition: [field('variable', 'Variable', { help: 'e.g. message, reply or one you set.' }), field('operator', 'Operator', { select: OPERATORS }), field('value', 'Value')],
    wait_for_reply: [field('timeoutHours', 'Give up after (hours)', { help: '1 to 720.' })],
    delay: [field('amount', 'Wait'), field('unit', 'Unit', { select: [['minutes', 'Minutes'], ['hours', 'Hours'], ['days', 'Days']] })],
    set_variable: [field('name', 'Variable'), field('value', 'Value')],
    http_request: [field('method', 'Method', { select: [['GET', 'GET'], ['POST', 'POST'], ['PUT', 'PUT'], ['PATCH', 'PATCH'], ['DELETE', 'DELETE']] }), field('url', 'Address', { help: 'https:// only.' }), field('body', 'Body', { rows: 2 }), output],
    handover: [field('note', 'Note for the person', { rows: 2 })],
  };
  const list = fields[node.kind] ?? [];
  return list.length ? <Stack spacing={1.25}>{list}</Stack> : null;
}
