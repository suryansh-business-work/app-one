import { Card } from '@dashapp/platform-ui';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { Catalog, Drawing, EventStart, Input, Limits } from './api.ts';
import { eventFields } from './offers.ts';
import { Rows, RulesField, ValueField } from './StepForm.tsx';

export const INPUT_KINDS: Record<string, string> = {
  text: 'Text', longtext: 'Long text', number: 'Number', boolean: 'Yes or no', date: 'Date', email: 'Email address', select: 'One of a list',
};
const LIMITS: Array<[keyof Limits, string]> = [
  ['maxSteps', 'Steps in one run'], ['maxTokens', 'AI tokens in one run'], ['runsPerDay', 'Runs in 24 hours'], ['atOnce', 'Runs at the same time'],
];

type Props = Readonly<{ drawing: Drawing; catalog: Catalog; disabled: boolean; onChange: (patch: Partial<Drawing>, field: string) => void }>;

/** Every event a workflow can start on: of the records known, and those that really happened here. */
export function eventsOf(catalog: Catalog): string[] {
  const known = catalog.known.flatMap((k) => ['created', 'updated', 'deleted'].map((a) => `${k.portal}.${k.module}.${a}`));
  return [...new Set([...catalog.seen.map((s) => s.event), ...known])].sort();
}

/** What is around the steps: what a run asks for, what starts one, and its limits. */
export function Around({ drawing, catalog, disabled, onChange }: Props) {
  const { starts, limits } = drawing;
  const events = eventsOf(catalog);
  return (
    <Stack spacing={1.5}>
      <Card title="What starts it">
        <Stack spacing={1.5}>
          <TextField
            select size="small" fullWidth label="By hand" value={starts.byHand || 'everyone'} disabled={disabled}
            onChange={(e) => onChange({ starts: { ...starts, byHand: e.target.value } }, 'byHand')}
          >
            <MenuItem value="everyone">Everyone may run it</MenuItem>
            <MenuItem value="admins">Owners and admins may run it</MenuItem>
            <MenuItem value="nobody">Nobody runs it by hand</MenuItem>
          </TextField>
          <Rows<EventStart>
            label="Events" rows={starts.events} disabled={disabled} addLabel="Start on an event"
            blank={() => ({ event: '', match: 'all', rules: [], once: false })}
            onChange={(next) => onChange({ starts: { ...starts, events: next } }, 'events')}
            help="For times and days, add a schedule once it is live."
            render={(e, set, i) => (
              <Stack spacing={1} sx={{ borderLeft: 2, borderColor: 'divider', pl: 1 }}>
                <ValueField label={`Event ${i + 1}`} value={e.event} onChange={(event) => set({ event })} suggestions={events} disabled={disabled} help="portal.module.created, such as crm.leads.created" />
                <RulesField
                  label={`Only when (event ${i + 1})`} leftLabel="Field" rules={e.rules} operators={catalog.operators} disabled={disabled}
                  suggestions={eventFields(catalog, e.event)} onChange={(rules) => set({ rules })}
                />
                {e.rules.length > 1 && (
                  <TextField select size="small" label={`Match ${i + 1}`} value={e.match || 'all'} disabled={disabled} onChange={(x) => set({ match: x.target.value })}>
                    <MenuItem value="all">Every rule</MenuItem>
                    <MenuItem value="any">Any rule</MenuItem>
                  </TextField>
                )}
                <FormControlLabel control={<Checkbox size="small" checked={e.once} disabled={disabled} onChange={(_, once) => set({ once })} />} label="Only once per record" />
              </Stack>
            )}
          />
        </Stack>
      </Card>
      <Card title="What a run asks for">
        <Rows<Input>
          label="Run inputs" rows={drawing.inputs} disabled={disabled} addLabel="Add an input"
          blank={() => ({ key: `input_${drawing.inputs.length + 1}`, label: '', kind: 'text', required: false, default: null, options: [], help: '' })}
          onChange={(inputs) => onChange({ inputs }, 'inputs')}
          help="Steps read one as {{input.key}}. A run that starts on an event takes the field with the same name."
          render={(input, set, i) => (
            <>
              <ValueField label={`Label ${i + 1}`} value={input.label} onChange={(label) => set({ label })} disabled={disabled} />
              <ValueField label={`Key ${i + 1}`} value={input.key} onChange={(key) => set({ key })} disabled={disabled} />
              <TextField select size="small" label={`Type ${i + 1}`} value={input.kind} disabled={disabled} onChange={(e) => set({ kind: e.target.value })}>
                {Object.entries(INPUT_KINDS).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
              </TextField>
              {input.kind === 'select' && (
                <ValueField label={`Choices ${i + 1}`} value={input.options.join('\n')} multiline help="One per line" disabled={disabled} onChange={(v) => set({ options: v.split('\n') })} />
              )}
              <ValueField label={`Default ${i + 1}`} value={input.default} onChange={(v) => set({ default: v })} disabled={disabled} />
              <FormControlLabel control={<Checkbox size="small" checked={input.required} disabled={disabled} onChange={(_, required) => set({ required })} />} label="Needed" />
            </>
          )}
        />
      </Card>
      <Card title="Limits">
        <Stack spacing={1.5}>
          <Typography variant="caption" color="text.secondary">0 = the organization's own limit.</Typography>
          {LIMITS.map(([key, label]) => (
            <TextField
              key={key} type="number" size="small" fullWidth label={label} value={limits[key]} disabled={disabled} slotProps={{ htmlInput: { min: 0 } }}
              onChange={(e) => onChange({ limits: { ...limits, [key]: Number(e.target.value) } }, key)}
            />
          ))}
          {limits.atOnce > 0 && (
            <TextField
              select size="small" fullWidth label="When that many run already" value={limits.whenBusy || 'queue'} disabled={disabled}
              onChange={(e) => onChange({ limits: { ...limits, whenBusy: e.target.value } }, 'whenBusy')}
            >
              <MenuItem value="queue">Wait in line</MenuItem>
              <MenuItem value="skip">Do not start</MenuItem>
            </TextField>
          )}
        </Stack>
      </Card>
    </Stack>
  );
}
