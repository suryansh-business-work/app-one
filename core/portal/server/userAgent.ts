const BROWSERS: Array<[string, string]> = [
  ['Edg/', 'Edge'],
  ['OPR/', 'Opera'],
  ['Firefox/', 'Firefox'],
  ['Chrome/', 'Chrome'],
  ['Safari/', 'Safari'],
  ['curl/', 'curl'],
];

const SYSTEMS: Array<[string, string]> = [
  ['Windows', 'Windows'],
  ['iPhone', 'iOS'],
  ['iPad', 'iPadOS'],
  ['Android', 'Android'],
  ['Mac OS X', 'macOS'],
  ['CrOS', 'ChromeOS'],
  ['Linux', 'Linux'],
];

/** Summarizes a User-Agent header as "Browser on OS" for login history; never stores the raw header. */
export function describeDevice(userAgent: string): string {
  const browser = BROWSERS.find(([token]) => userAgent.includes(token))?.[1] ?? 'Unknown browser';
  const system = SYSTEMS.find(([token]) => userAgent.includes(token))?.[1];
  return system ? `${browser} on ${system}` : browser;
}
