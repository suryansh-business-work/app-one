import { Alert, FormControl, FormControlLabel, FormHelperText, FormLabel, Radio, RadioGroup, Stack, TextField } from '@mui/material';
import { Link } from 'react-router-dom';
import { joinPath, toSlug, type AgentKind, type Overview, type Settings } from '../../api.ts';
import { monoFont } from '../../theme.ts';
import { SlackChannelField } from '../SlackChannelField.tsx';
import type { WizardState } from './wizardState.ts';

type Props = Readonly<{ state: WizardState; update: (changes: Partial<WizardState>) => void; overview: Overview; settings: Settings }>;

export function StepBasics({ state, update, overview, settings }: Props) {
  const slug = toSlug(state.name);
  const agentStatus = overview.agents[state.agent];
  return (
    <Stack spacing={2}>
      <TextField
        label="App name" required autoFocus value={state.name} onChange={(event) => update({ name: event.target.value })} placeholder="Pet Care"
        helperText={slug ? <>Created in <span style={{ fontFamily: monoFont }}>{joinPath(overview.appsDir, slug)}</span></> : 'The display name, for example "Pet Care".'}
      />
      <SlackChannelField value={state.slackChannelId} onChange={(value) => update({ slackChannelId: value })} helperText="Create, build and release updates for this app go here. Leave empty to use the default channel." />
      <FormControl>
        <FormLabel>Agent</FormLabel>
        <RadioGroup row value={state.agent} onChange={(event) => update({ agent: event.target.value as AgentKind })}>
          <FormControlLabel value="claude" control={<Radio size="small" />} label="Claude Code" />
          <FormControlLabel value="codex" control={<Radio size="small" />} label="Codex" />
        </RadioGroup>
        {state.agent === 'claude' && <FormHelperText>Permission mode: {settings.claudePermissionMode}. Change it in <Link to="/config?tab=settings">Portal settings</Link>.</FormHelperText>}
      </FormControl>
      {(!agentStatus.binary || !agentStatus.skillLinked) && (
        <Alert severity="warning">
          {agentStatus.binary ? 'The create-app skill is not linked for this agent.' : 'The CLI for this agent was not found.'} Fix it from the <Link to="/">Dashboard</Link>.
        </Alert>
      )}
    </Stack>
  );
}
