/** Creating, editing and removing a team structure. */
import { FormDialog, check, request } from '@dashapp/platform-ui';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import { useState } from 'react';
import { createRecord, text, updateRecord, type Rec } from '../api.ts';
import { Field } from '../common.tsx';
import { ORG_LIMITS as L, structureSchema, type StructureValues } from './schemas.ts';
import { teamPath } from './seat.ts';

export function TeamDialog({ org, team, onClose, onDone }: Readonly<{ org: string; team?: Rec; onClose: () => void; onDone: (rec: Rec) => void }>) {
  const [value, setValue] = useState<StructureValues>({ name: text(team, 'name'), description: text(team, 'description'), active: team?.values.active !== false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog title={team ? 'Edit team' : 'New team structure'} submitLabel={team ? 'Save' : 'Create'} onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const result = check(structureSchema, value);
        setErrors(result.errors);
        if (!result.ok) return;
        onDone(team ? await updateRecord(org, 'team-structures', team, result.value) : await createRecord(org, 'team-structures', result.value));
      }}>
      <Field label="Name" value={value.name} onChange={(name) => setValue({ ...value, name })} error={errors.name} required maxLength={L.nameMax} />
      <Field label="Description" value={value.description} onChange={(description) => setValue({ ...value, description })} error={errors.description} multiline />
      {team && (
        <FormControlLabel label="A team of today (untick it for a past or planned one)"
          control={<Checkbox checked={value.active} onChange={(e) => setValue({ ...value, active: e.target.checked })} />} />
      )}
    </FormDialog>
  );
}

export function RemoveTeamDialog({ org, team, onClose, onDone }: Readonly<{ org: string; team: Rec; onClose: () => void; onDone: () => void }>) {
  return (
    <FormDialog title={`Remove ${text(team, 'name')}?`} submitLabel="Remove team" busyLabel="Removing…" danger maxWidth="xs" onClose={onClose}
      description="Every seat in it goes too, with its pay and scorecard. Nobody’s employee record changes."
      onSubmit={async () => {
        await request(teamPath(org, team.id), { method: 'DELETE' });
        onDone();
      }}>
      {null}
    </FormDialog>
  );
}
