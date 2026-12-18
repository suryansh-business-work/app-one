/**
 * What a personal link (`/s/<token>`) from an email opens: rating a closed ticket, one ticket, or all the tickets of an
 * address. The server says which; the link's last part is the key, so it is shown nowhere on the page. A used, expired
 * or wrong link says so.
 */
import { ApiError, Loading, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import { MyTickets, OneTicket, type CustomerTicket, type TicketLine } from './MyTickets.tsx';
import { RatingPage, type Rated } from './RatingPage.tsx';

type Answer = { org: { name: string; logo: string | null } } & (
  | { kind: 'my-tickets'; page: { email: string; tickets: TicketLine[] } }
  | { kind: 'ticket-page'; page: { ticket: CustomerTicket } }
  | { kind: 'rating'; page: Rated }
);

/** What a link that does not open says. */
function closedText(error: Error): string {
  if (!(error instanceof ApiError) || error.status >= 500) return 'This page could not be opened. Please try again in a moment.';
  const status = (error.body as { status?: string } | null)?.status;
  if (status === 'used') return 'This ticket is already rated. Thank you!';
  if (status === 'expired') return 'This link has expired.';
  return 'This link is not valid.';
}

export function LinkPage({ token }: Readonly<{ token: string }>) {
  const path = `/api/t/${encodeURIComponent(token)}`;
  const loaded = useApi<Answer>(path);
  if (loaded.error) return <Alert severity="info">{closedText(loaded.error)}</Alert>;
  if (!loaded.data) return <Loading />;
  const { org, ...answer } = loaded.data;
  if (answer.kind === 'my-tickets') return <MyTickets path={path} org={org.name} email={answer.page.email} tickets={answer.page.tickets} />;
  if (answer.kind === 'ticket-page') return <OneTicket path={path} org={org.name} ticket={answer.page.ticket} />;
  return <RatingPage path={path} org={org.name} page={answer.page} />;
}
