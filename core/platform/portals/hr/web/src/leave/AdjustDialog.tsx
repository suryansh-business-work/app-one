/** Add days to (or take days from) one employee's leave balance for a leave year, with the reason. */
import { FormAutocomplete, FormDialog, FormNumber, FormSelect, FormText, useChoices, useSchemaForm } from '@dashapp/platform-ui';
import { useEffect } from 'react';
import { hrPost, type Rec } from '../api.ts';
import { peopleOptions, Row } from '../common.tsx';
import { adjustmentSchema } from './schemas.ts';
import { useLeaveTypes } from './types.ts';

type Props = Readonly<{
  org: string;
  year: number;
  /** The employee, when adjusting from a profile; otherwise pick one of `employees`. */
  employee?: { id: string; name: string };
  employees?: Rec[];
  onClose: () => void;
  onDone: () => void;
}>;

export function AdjustDialog({ org, year, employee, employees = [], onClose, onDone }: Props) {
  const kinds = useChoices('leave', 'leaveType');
  const form = useSchemaForm(adjustmentSchema, {
    defaultValues: { employeeId: employee?.id ?? '', leaveType: '', days: '', note: '' },
    onSubmit: async (values) => {
      await hrPost(org, 'leave/adjustments', { ...values, leaveYear: year });
      onDone();
    },
  });
  // Only paid types in use have a balance; every kind is offered when the types cannot be read.
  const { adjustable } = useLeaveTypes(org);
  const types = adjustable.length ? adjustable.map(([value, label]) => ({ value, label })) : kinds.offered();
  const only = types.length === 1 ? types[0]!.value : '';
  const { setValue } = form;
  useEffect(() => {
    if (only) setValue('leaveType', only);
  }, [only, setValue]);
  return (
    <FormDialog title={`Adjust a leave balance for ${year}`} submitLabel="Adjust" description={employee?.name} form={form} onClose={onClose}>
      {!employee && <FormAutocomplete name="employeeId" label="Employee" options={peopleOptions(employees)} />}
      <Row>
        <FormSelect name="leaveType" label="Leave type" options={types} />
        <FormNumber name="days" label="Days" hint="Positive adds days, negative takes them away; in half days." slotProps={{ htmlInput: { step: 0.5 } }} />
      </Row>
      <FormText name="note" label="Reason" multiline minRows={2} />
    </FormDialog>
  );
}
