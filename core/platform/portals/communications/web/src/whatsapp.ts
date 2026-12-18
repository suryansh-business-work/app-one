/** The WhatsApp template a message was sent with, by its name. */
import { moduleApi, useApi, usePortal, withQuery, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
import { str } from './api.ts';

export function useWhatsappTemplate(name: string): PortalRecord | undefined {
  const { org } = usePortal();
  const query = new URLSearchParams({ pageSize: '25', q: name, 'f.channel': 'whatsapp' }).toString();
  const { data } = useApi<RecordPage>(name ? withQuery(moduleApi(org.slug, 'templates'), query) : null);
  return data?.items.find((t) => str(t.values.name) === name);
}
