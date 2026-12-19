/** The steps a bot is built from: their names, exits, card lines and settings forms (as server/src/flow.rs reads them). */
import type { FlowExit, FlowKind, FlowNode } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { str } from './common.tsx';
import { TemplateFields } from './TemplateFields.tsx';

export const KINDS: FlowKind[] = [
  { kind: 'trigger', label: 'Start', description: 'The message that starts the bot.', single: true },
  { kind: 'message', label: 'Message', description: 'Sends a text.' },
  { kind: 'buttons', label: 'Buttons', description: 'Asks with up to 3 buttons; each one is an exit.' },
  { kind: 'list', label: 'List', description: 'Asks with a list of up to 10 options; each one is an exit.' },
  { kind: 'question', label: 'Question', description: 'Asks, checks the answer and keeps it under a name.' },
  { kind: 'media', label: 'File', description: 'Sends a picture, video, sound or document.' },
  { kind: 'template', label: 'Template', description: 'Sends an approved WhatsApp template; the only message allowed a day after the person last wrote.' },
  { kind: 'keywords', label: 'Words', description: 'Goes one way for each line of words the last message has.' },
  { kind: 'condition', label: 'Condition', description: 'Goes yes or no on an answer or variable.' },
  { kind: 'set_variable', label: 'Set a variable', description: 'Keeps a value for later steps.' },
  { kind: 'delay', label: 'Wait', description: 'Goes on by itself after a time.' },
  { kind: 'ai_answer', label: 'AI answer', description: 'The model answers the person as you tell it to.' },
  { kind: 'ai_sort', label: 'AI sorting', description: 'The model picks one of your labels; each one is an exit.' },
  { kind: 'tag', label: 'Tag', description: 'Adds a tag to the contact or takes it away.' },
  { kind: 'handover', label: 'Give to a person', description: 'Ends the bot; it stays quiet while a person answers.' },
  { kind: 'end', label: 'End', description: 'Ends the run.' },
];
export const stepName = (kind: string) => KINDS.find((k) => k.kind === kind)?.label ?? kind;

const ANSWERS: Array<[string, string]> = [['text', 'Any text'], ['number', 'A number'], ['email', 'An email address'], ['phone', 'A phone number'], ['date', 'A date'], ['file', 'A file']];
export const MEDIA: Array<[string, string]> = [['image', 'Picture'], ['video', 'Video'], ['audio', 'Sound'], ['document', 'Document']];
const OPERATORS: Array<[string, string]> = [
  ['contains', 'contains'], ['equals', 'is'], ['starts_with', 'starts with'], ['matches', 'is one of (a, b)'], ['is_empty', 'is empty'], ['not_empty', 'is not empty'],
];
const UNITS: Array<[string, string]> = [['minutes', 'Minutes'], ['hours', 'Hours'], ['days', 'Days']];
export const BUILT_IN = ['message', 'contact.name', 'contact.phone', 'number', 'bot', 'business'];

/** The lines of a text setting, without the empty ones. */
export const lines = (v: unknown): string[] => str(v).split('\n').map((l) => l.trim()).filter(Boolean);

/** The exits of a step, named as the server names them. */
export function exitsOf(node: FlowNode): FlowExit[] {
  const c = node.config ?? {};
  const each = (name: string, all: string[], more: FlowExit[]) => [...all.map((l, i) => ({ id: `${name}:${i}`, label: l.split('|')[0]!.trim() })), ...more];
  const other = { id: 'other', label: 'Something else' };
  const timeout = { id: 'timeout', label: 'No answer in time' };
  switch (node.kind) {
    case 'condition': return [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }];
    case 'question': return [{ id: 'next', label: 'Answered' }, other, timeout];
    case 'buttons':
    case 'list': return each('option', lines(c.options), [other, timeout]);
    case 'keywords': return each('route', lines(c.routes), [other]);
    case 'ai_sort': return each('label', lines(c.labels), [other]);
    case 'ai_answer': return [{ id: 'next', label: 'Next' }, { id: 'failed', label: 'No answer from the model' }];
    case 'handover':
    case 'end': return [];
    default: return [{ id: 'next', label: 'Next' }];
  }
}

/** The line a step's card shows. */
export function summaryOf(node: FlowNode): string {
  const c = node.config ?? {};
  switch (node.kind) {
    case 'trigger': return 'A message starts the bot';
    case 'message':
    case 'buttons':
    case 'list':
    case 'question': return str(c.text);
    case 'media': return str(c.caption) || str(c.url);
    case 'template': return str(c.template);
    case 'keywords': return lines(c.routes).join(' / ');
    case 'ai_sort': return lines(c.labels).join(' / ');
    case 'condition': return [str(c.variable), OPERATORS.find(([v]) => v === c.operator)?.[1], str(c.value)].filter(Boolean).join(' ');
    case 'set_variable': return str(c.name);
    case 'delay': return [str(c.amount), str(c.unit)].filter(Boolean).join(' ');
    case 'ai_answer': return str(c.instruction);
    case 'tag': return str(c.tag);
    case 'handover': return str(c.note) || str(c.text);
    default: return '';
  }
}

/** The names a bot's steps fill, for the hint in the settings. */
export const variablesOf = (nodes: readonly FlowNode[]): string[] =>
  [...new Set([...BUILT_IN, ...nodes.flatMap((n) => [str(n.config?.saveAs), n.kind === 'set_variable' ? str(n.config?.name) : '']).filter(Boolean)])];

type Field = { key: string; label: string; rows?: number; help?: string; select?: Array<[string, string]>; number?: boolean; toggle?: boolean };

const SAVE: Field = { key: 'saveAs', label: 'Keep the answer as', help: 'A name of letters, numbers and underscores. Later steps use it as {{ name }}.' };
const WAITS: Field[] = [
  { key: 'retries', label: 'Ask again when it is not an answer (times)', number: true, help: '0 to 5; 1 when empty.' },
  { key: 'retryText', label: 'What it says then', rows: 2 },
  { key: 'timeoutHours', label: 'Wait for the answer (hours)', number: true, help: '1 to 720; 24 when empty.' },
];
const FIELDS: Record<string, Field[]> = {
  message: [{ key: 'text', label: 'Message', rows: 4 }],
  buttons: [{ key: 'text', label: 'Question', rows: 3 }, { key: 'options', label: 'Buttons', rows: 3, help: 'One a line, at most 3 of 20 characters.' }, SAVE, ...WAITS],
  list: [
    { key: 'text', label: 'Question', rows: 3 }, { key: 'options', label: 'Options', rows: 4, help: 'One a line, at most 10 of 24 characters. Add a description after |.' },
    { key: 'button', label: 'Text of the button that opens the list', help: '"Choose" when empty.' }, SAVE, ...WAITS,
  ],
  question: [{ key: 'text', label: 'Question', rows: 3 }, { key: 'answer', label: 'The answer is', select: ANSWERS }, SAVE, ...WAITS],
  media: [{ key: 'mediaType', label: 'Kind of file', select: MEDIA }, { key: 'url', label: 'Address of the file', help: 'A public https:// address.' }, { key: 'caption', label: 'Text under it', rows: 2 }],
  // It has its own fields: the templates Integrations knows.
  template: [],
  keywords: [{ key: 'routes', label: 'Words', rows: 4, help: 'One way a line; its words separated by commas.' }],
  condition: [{ key: 'variable', label: 'Variable', help: 'An answer you kept, or message, contact.name …' }, { key: 'operator', label: 'Compare', select: OPERATORS }, { key: 'value', label: 'With' }],
  set_variable: [{ key: 'name', label: 'Variable' }, { key: 'value', label: 'Value', rows: 2 }],
  delay: [{ key: 'amount', label: 'Wait', number: true }, { key: 'unit', label: 'Unit', select: UNITS }],
  ai_answer: [
    { key: 'instruction', label: 'Tell the model how to answer', rows: 5, help: 'What it may say, prices and facts it needs, the tone. It also reads the last messages of the chat.' },
    { key: 'send', label: 'Send the answer to the person', toggle: true }, SAVE,
  ],
  ai_sort: [{ key: 'labels', label: 'Labels', rows: 4, help: 'One a line, 2 to 10.' }, SAVE],
  tag: [{ key: 'action', label: 'What to do', select: [['add', 'Add the tag'], ['remove', 'Take the tag away']] }, { key: 'tag', label: 'Tag' }],
  handover: [
    { key: 'text', label: 'Last message of the bot', rows: 2 }, { key: 'note', label: 'Note for the person', rows: 2 },
    { key: 'hours', label: 'Bots stay quiet (hours)', number: true, help: 'Empty: as the bot or the settings say. 0: until the chat is given back.' },
  ],
};

type InspectorProps = Readonly<{ node: FlowNode; variables: string[]; update: (config: Record<string, unknown>) => void; readOnly: boolean }>;

/** The settings form of one step. */
export function Inspector({ node, variables, update, readOnly }: InspectorProps): ReactNode {
  const fields = FIELDS[node.kind];
  if (!fields) return null;
  const c = node.config ?? {};
  return (
    <Stack spacing={1.25}>
      {node.kind === 'template' && (
        <TemplateFields value={{ template: str(c.template), params: str(c.params), url: str(c.url) }} onChange={(v) => update({ ...c, ...v })} disabled={readOnly} />
      )}
      {fields.map((f) => (f.toggle ? (
        <FormControlLabel
          key={f.key} label={f.label} disabled={readOnly}
          control={<Switch size="small" checked={c[f.key] !== false} onChange={(e) => update({ ...c, [f.key]: e.target.checked })} />}
        />
      ) : (
        <TextField
          key={f.key} size="small" label={f.label} helperText={f.help} disabled={readOnly} value={str(c[f.key])} type={f.number ? 'number' : 'text'}
          select={!!f.select} multiline={!!f.rows} minRows={f.rows} onChange={(e) => update({ ...c, [f.key]: e.target.value })}
        >
          {f.select?.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
        </TextField>
      )))}
      <Box>
        <Typography variant="caption" color="text.secondary">Texts may use these, written as {'{{ name }}'}:</Typography>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
          {variables.map((v) => <Chip key={v} size="small" variant="outlined" label={v} />)}
        </Stack>
      </Box>
    </Stack>
  );
}
