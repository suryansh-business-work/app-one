import { z } from 'zod';

// zod compiles its parsers with `new Function`, which the portals' Content-Security-Policy forbids (the browser reports
// every try). Without it zod reads the same schemas the plain way.
z.config({ jitless: true });

export { z };
