/** Creating, editing and removing a team structure. */
import { FormCheckbox, FormDialog, FormText, request, useSchemaForm } from '@dashapp/platform-ui';
import { createRecord, text, updateRecord, type Rec } from '../api.ts';
import { structureSchema } from './schemas.ts';
import { teamPath } from './seat.ts';

export function TeamDialog({ org, team, onClose, onDone }: Readonly<{ org: string; team?: Rec; onClose: () => void; onDone: (rec: Rec) => void }>) {
  const form = useSchemaForm(structureSchema, {
    defaultValues: { name: text(team, 'name'), description: text(team, 'description'), active: team?.values.active !== false },
    onSubmit: async (values) => onDone(await (team ? updateRecord(org, 'team-structures', team, values) : createRecord(org, 'team-structures', values))),
  });
  return (
    <FormDialog title={team ? 'Edit team' : 'New team structure'} submitLabel={team ? 'Save' : 'Create'} form={form} onClose={onClose}>
      <FormText name="name" label="Name" required />
      <FormText name="description" label="Description" multiline minRows={2} />
      {team && <FormCheckbox name="active" label="A team of today (untick it for a past or planned one)" />}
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
