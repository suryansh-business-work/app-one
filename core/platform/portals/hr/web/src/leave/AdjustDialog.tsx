/** Add days to (or take days from) one employee's leave balance for a leave year, with the reason. */
import { FormDialog, check, useChoices } from '@dashapp/platform-ui';
import { useState } from 'react';
import { hrPost, text, type Rec } from '../api.ts';
import { Choice, Field, Row } from '../common.tsx';
import { choicesOf } from '../labels.ts';
import { adjustmentSchema, type AdjustValues } from './schemas.ts';

type Props = Readonly<{
  org: string;
  year: number;
  /** The employee, when adjusting from a profile; otherwise pick one of `employees`. */
  employee?: { id: string; name: string };
  employees?: Rec[];
  leaveType?: string;
  onClose: () => void;
  onDone: () => void;
}>;

export function AdjustDialog({ org, year, employee, employees = [], leaveType = '', onClose, onDone }: Props) {
  const [values, setValues] = useState<AdjustValues>({ employeeId: employee?.id ?? '', leaveType, leaveYear: String(year), days: '', note: '' });
  const kinds = useChoices('leave', 'leaveType');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof AdjustValues) => (v: string) => setValues((c) => ({ ...c, [key]: v }));
  const save = async () => {
    const r = check(adjustmentSchema, values);
    setErrors(r.errors);
    if (!r.ok) return;
    await hrPost(org, 'leave/adjustments', r.value);
    onDone();
  };
  return (
    <FormDialog title={`Adjust a leave balance for ${values.leaveYear}`} submitLabel="Adjust" onClose={onClose} onFieldErrors={setErrors} onSubmit={save}
      description={employee ? employee.name : undefined}>
      {!employee && <Choice label="Employee" value={values.employeeId} onChange={set('employeeId')} options={employees.map((e) => [e.id, text(e, 'name')])} error={errors.employeeId} />}
      <Row>
        <Choice label="Leave type" value={values.leaveType} onChange={set('leaveType')} options={choicesOf(kinds, values.leaveType)} error={errors.leaveType} />
        <Field label="Days" type="number" value={values.days} onChange={set('days')} error={errors.days} help="Positive adds days, negative takes them away; in half days." />
      </Row>
      <Field label="Reason" value={values.note} onChange={set('note')} error={errors.note} multiline />
    </FormDialog>
  );
}
