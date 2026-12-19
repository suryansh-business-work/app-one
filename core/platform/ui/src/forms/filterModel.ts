import { msg, t } from '../i18n/texts.ts';
/**
 * The advanced filter of a list (audiences, contacts): rules in an ALL/ANY group, plus nested groups. The same JSON
 * goes to the server (`FilterTree`), so the server reads exactly what the person built.
 */
export type FilterFieldKind = 'text' | 'list' | 'number' | 'date' | 'boolean';

export type FilterFieldDef = {
  key: string;
  label: string;
  kind: FilterFieldKind;
  /** Values a person picks from (a stage, a city); free typing when absent. */
  options?: ReadonlyArray<{ value: string; label: string }>;
};

export type FilterOperator =
  | 'in' | 'not_in' | 'contains' | 'eq' | 'ne' | 'is_empty' | 'is_not_empty'
  | 'gte' | 'lte' | 'between' | 'last_days' | 'older_days' | 'is_true' | 'is_false';

/** What an operator needs: nothing, one value, many values, a [min, max] pair, or a number of days. */
export type OperatorInput = 'none' | 'one' | 'many' | 'range' | 'days';

export type FilterRule = { field: string; op: FilterOperator; value?: string | null; values?: string[] | null };
export type FilterGroup = { match: 'ALL' | 'ANY'; rules: FilterRule[] };
export type FilterTree = FilterGroup & { groups: FilterGroup[] };

export const FILTER_LIMITS = { rules: 20, groups: 5, values: 100 } as const;

type OpDef = { op: FilterOperator; label: string; input: OperatorInput };

const TEXT_OPS: readonly OpDef[] = [
  { op: 'in', label: msg('is any of'), input: 'many' },
  { op: 'not_in', label: msg('is none of'), input: 'many' },
  { op: 'contains', label: msg('contains'), input: 'one' },
  { op: 'is_empty', label: msg('is empty'), input: 'none' },
  { op: 'is_not_empty', label: msg('is not empty'), input: 'none' },
];
const OPS: Readonly<Record<FilterFieldKind, readonly OpDef[]>> = {
  text: TEXT_OPS,
  list: TEXT_OPS,
  number: [
    { op: 'gte', label: msg('at least'), input: 'one' },
    { op: 'lte', label: msg('at most'), input: 'one' },
    { op: 'eq', label: msg('equals'), input: 'one' },
    { op: 'between', label: msg('between'), input: 'range' },
  ],
  date: [
    { op: 'last_days', label: msg('in the last … days'), input: 'days' },
    { op: 'older_days', label: msg('more than … days ago'), input: 'days' },
    { op: 'gte', label: msg('on or after'), input: 'one' },
    { op: 'lte', label: msg('on or before'), input: 'one' },
    { op: 'between', label: msg('between'), input: 'range' },
    { op: 'is_empty', label: msg('is empty'), input: 'none' },
    { op: 'is_not_empty', label: msg('is not empty'), input: 'none' },
  ],
  boolean: [
    { op: 'is_true', label: msg('is yes'), input: 'none' },
    { op: 'is_false', label: msg('is no'), input: 'none' },
  ],
};
/** Operators an old saved filter or an AI answer may hold, offered while a rule uses them. */
const EXTRA_OPS: readonly OpDef[] = [
  { op: 'eq', label: msg('equals'), input: 'one' },
  { op: 'ne', label: msg('is not'), input: 'one' },
];

export const operatorsFor = (kind: FilterFieldKind): readonly OpDef[] => OPS[kind];
export const operatorDef = (kind: FilterFieldKind, op: string): OpDef | undefined => OPS[kind].find((d) => d.op === op) ?? EXTRA_OPS.find((d) => d.op === op);

export const emptyFilter = (): FilterTree => ({ match: 'ALL', rules: [], groups: [] });

/** A new rule on `field` with that field's first operator. */
export function newRule(field: FilterFieldDef): FilterRule {
  return { field: field.key, op: OPS[field.kind][0]!.op, value: null, values: null };
}

const filled = (value: string | null | undefined) => (value ?? '').trim() !== '';

/** Has the rule everything its operator needs? */
export function isRuleComplete(rule: FilterRule, fields: readonly FilterFieldDef[]): boolean {
  const field = fields.find((f) => f.key === rule.field);
  const def = field ? operatorDef(field.kind, rule.op) : undefined;
  if (!def) return false;
  switch (def.input) {
    case 'none': return true;
    case 'many': return (rule.values ?? []).some(filled);
    case 'range': return (rule.values ?? []).filter(filled).length === 2;
    case 'days': return Number(rule.value) > 0;
    default: return filled(rule.value);
  }
}

/** The filter to send: unfinished rules and empty groups dropped, values trimmed; null when nothing is left. */
export function cleanFilter(tree: FilterTree | null | undefined, fields: readonly FilterFieldDef[]): FilterTree | null {
  if (!tree) return null;
  const clean = (group: FilterGroup): FilterGroup => ({
    match: group.match,
    rules: group.rules.filter((r) => isRuleComplete(r, fields)).map((r) => ({
      field: r.field,
      op: r.op,
      value: filled(r.value) ? r.value!.trim() : null,
      values: (r.values ?? []).map((v) => v.trim()).filter(Boolean).slice(0, FILTER_LIMITS.values),
    })),
  });
  const root = clean(tree);
  const groups = tree.groups.map(clean).filter((g) => g.rules.length > 0);
  return root.rules.length === 0 && groups.length === 0 ? null : { ...root, groups };
}

export const ruleCount = (tree: FilterTree) => tree.rules.length + tree.groups.reduce((sum, g) => sum + g.rules.length, 0);
export const canAddRule = (tree: FilterTree) => ruleCount(tree) < FILTER_LIMITS.rules;
export const canAddGroup = (tree: FilterTree) => canAddRule(tree) && tree.groups.length < FILTER_LIMITS.groups;

/** "Stage is any of New, Contacted" — a rule in words (summaries, saved list descriptions). */
export function describeRule(rule: FilterRule, fields: readonly FilterFieldDef[]): string {
  const field = fields.find((f) => f.key === rule.field);
  if (!field) return rule.field;
  const def = operatorDef(field.kind, rule.op);
  const show = (v: string) => field.options?.find((o) => o.value === v)?.label ?? v;
  const label = def ? t(def.label) : rule.op;
  switch (def?.input) {
    case 'none': return `${field.label} ${label}`;
    case 'many': return `${field.label} ${label} ${(rule.values ?? []).map(show).join(', ')}`;
    case 'range': return t('{{field}} between {{from}} and {{to}}', { field: field.label, from: (rule.values ?? [])[0] ?? '…', to: (rule.values ?? [])[1] ?? '…' });
    case 'days': return `${field.label} ${label.replace('…', String(rule.value ?? '…'))}`;
    default: return `${field.label} ${label} ${show(rule.value ?? '')}`;
  }
}

/** The whole filter in words: rules joined by "and"/"or", groups in brackets. */
export function describeFilterTree(tree: FilterTree | null, fields: readonly FilterFieldDef[]): string {
  if (!tree) return t('Everyone');
  const joint = (match: FilterGroup['match']) => ` ${match === 'ALL' ? t('and') : t('or')} `;
  const group = (g: FilterGroup) => g.rules.map((r) => describeRule(r, fields)).join(joint(g.match));
  const parts = [group(tree), ...tree.groups.map(group).filter(Boolean).map((text) => `(${text})`)].filter(Boolean);
  return parts.join(joint(tree.match)) || t('Everyone');
}
