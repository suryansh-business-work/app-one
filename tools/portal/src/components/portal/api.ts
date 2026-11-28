import type { RecordValue, RecordView } from '../../../server/portals/records.ts';
import type { ModuleField } from '../../../server/portals/types.ts';

export type { BoardColumn, RecordPage, RecordValue, RecordView, SecretView } from '../../../server/portals/records.ts';
export type { DatabaseInfo, PortalInsights, PortalState } from '../../../server/portals/service.ts';
export type { ProjectSummary } from '../../../server/portals/summary.ts';

/** A form value: strings for text, numbers and dates; arrays for multi-choice and tags; booleans for switches. */
export type FormValue = string | string[] | boolean;
export type FormValues = Record<string, FormValue>;

export const viewerTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function portalApi(projectId: string, portalId: string): string {
  return `/projects/${projectId}/portal/${portalId}`;
}

export function moduleApi(projectId: string, portalId: string, moduleId: string): string {
  return `${portalApi(projectId, portalId)}/m/${moduleId}`;
}

function defaultFormValue(field: ModuleField): FormValue {
  if (field.type === 'boolean') return field.defaultValue === true;
  if (field.type === 'multiselect' || field.type === 'tags') return Array.isArray(field.defaultValue) ? field.defaultValue : [];
  return field.defaultValue === undefined || Array.isArray(field.defaultValue) ? '' : String(field.defaultValue);
}

function toFormValue(field: ModuleField, value: RecordValue | undefined): FormValue {
  if (field.type === 'secret') return '';
  if (Array.isArray(value)) return value;
  if (typeof value === 'boolean') return value;
  if (value === null || value === undefined || typeof value === 'object') return field.type === 'boolean' ? false : '';
  return String(value);
}

/** Form values for a new record (defaults) or an existing one (secrets start blank, so blank keeps them). */
export function initialFormValues(fields: readonly ModuleField[], record: RecordView | null): FormValues {
  return Object.fromEntries(fields.map((field) => [field.key, record ? toFormValue(field, record.values[field.key]) : defaultFormValue(field)]));
}
