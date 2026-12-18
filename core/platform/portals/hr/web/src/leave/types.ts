/** The organization's leave types: which are unpaid, and which have a balance to adjust. */
import { listQuery, moduleApi, useApi, withQuery, type RecordPage } from '@dashapp/platform-ui';
import { text } from '../api.ts';

export function useLeaveTypes(org: string, enabled = true) {
  const state = useApi<RecordPage>(enabled ? withQuery(moduleApi(org, 'leave-types'), listQuery({ sort: { field: 'name', dir: 'asc' }, pageSize: 100 })) : null);
  const types = state.data?.items ?? [];
  return {
    unpaid: new Set(types.filter((t) => t.values.paid === false).map((t) => text(t, 'code'))),
    /** The paid types in use, as a drop-down takes them; empty until they load, or when they cannot. */
    adjustable: types.filter((t) => t.values.paid !== false && t.values.active !== false).map((t): [string, string] => [text(t, 'code'), text(t, 'name')]),
  };
}
