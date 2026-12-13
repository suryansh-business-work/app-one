/**
 * The super-admins added in the portal (server/platform/superAdmins.ts), kept in memory so the access check stays
 * synchronous. Filled from MongoDB when the portal connects, after every change, and once a minute (another process
 * may have changed the list). No imports: tenants.ts and auth.ts read it without an import cycle.
 */
let added: ReadonlySet<string> = new Set();

export function setAddedAdmins(emails: Iterable<string>): void {
  added = new Set([...emails].map((email) => email.trim().toLowerCase()));
}

export function isAddedAdmin(email: string): boolean {
  return added.has(email.trim().toLowerCase());
}
