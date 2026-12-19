/** Starts a checklist for someone, and makes or changes a template. */
import { FormAutocomplete, FormDialog, FormNumber, FormRows, FormSelect, FormSwitch, FormText, useSchemaForm } from '@dashapp/platform-ui';
import { text, type Rec } from '../api.ts';
import { Row } from '../common.tsx';
import { OWNER, PURPOSE, saveTemplate, startList, type Checklist, type Template } from './api.ts';
import { startSchema, templateSchema } from './schemas.ts';

const optionsOf = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

export function StartDialog({ org, people, templates, onClose, onDone }: Readonly<{ org: string; people: Rec[]; templates: Template[]; onClose: () => void; onDone: (made: Checklist) => void }>) {
  const form = useSchemaForm(startSchema, {
    defaultValues: { employeeId: '', templateId: '' },
    onSubmit: async (values) => onDone(await startList(org, values)),
  });
  return (
    <FormDialog title="Start a checklist" description="Its steps get their days from the joining day or the last working day." submitLabel="Start" busyLabel="Starting…" form={form} onClose={onClose}>
      <FormAutocomplete name="employeeId" label="Employee" required options={people.map((p) => ({ value: p.id, label: `${text(p, 'name')} (${text(p, 'email')})` }))} />
      <FormSelect name="templateId" label="Template" required options={templates.map((t) => ({ value: t.id, label: `${t.name} (${PURPOSE[t.purpose]})` }))} />
    </FormDialog>
  );
}

const NEW_STEP = { label: '', owner: 'hr', days: '0' };

export function TemplateDialog({ org, template, onClose, onDone }: Readonly<{ org: string; template: Template | null; onClose: () => void; onDone: () => void }>) {
  const form = useSchemaForm(templateSchema, {
    defaultValues: {
      name: template?.name ?? '',
      purpose: template?.purpose ?? 'joining',
      auto: template?.auto ?? false,
      steps: template?.steps.map((s) => ({ ...s, days: String(s.days) })) ?? [NEW_STEP],
    },
    onSubmit: async (values) => {
      await saveTemplate(org, template?.id ?? null, values);
      onDone();
    },
  });
  const leaving = form.watch('purpose') === 'leaving';
  return (
    <FormDialog
      title={template ? `Edit “${template.name}”` : 'New template'} description="Checklists that are already running stay as they are."
      submitLabel="Save" busyLabel="Saving…" maxWidth="md" form={form} onClose={onClose}
    >
      <Row>
        <FormText name="name" label="Name" required />
        <FormSelect name="purpose" label="For" options={optionsOf(PURPOSE)} />
      </Row>
      <FormSwitch name="auto" label={leaving ? 'Start it by itself when an exit is recorded' : 'Start it by itself when someone is hired'} />
      <FormRows name="steps" label="Steps" rowTitle={(_, i) => `Step ${i + 1}`} addLabel="Add a step" newRow={() => NEW_STEP} min={1} max={60} reorderable>
        {(nameOf) => (
          <>
            <FormText name={nameOf('label')} label="What to do" required />
            <Row>
              <FormSelect name={nameOf('owner')} label="Who does it" options={optionsOf(OWNER)} />
              <FormNumber name={nameOf('days')} label="Days" required hint={leaving ? 'From the last working day; use -3 for three days before.' : 'From the joining day; use -3 for three days before.'} />
            </Row>
          </>
        )}
      </FormRows>
    </FormDialog>
  );
}
