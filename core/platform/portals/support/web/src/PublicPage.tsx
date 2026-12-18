/** Support's pages without sign-in: rating a closed ticket (`/s/<token>`) and an organization's help page (`/help/<org>`). */
import { ColorModeProvider } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import { HelpPage } from './HelpPage.tsx';
import { RatingPage } from './RatingPage.tsx';

export type OpenPage = { kind: 'rating'; token: string } | { kind: 'help'; org: string };

/** The public page a path names, or null for the portal itself. */
export function publicPage(pathname: string): OpenPage | null {
  const rating = /^\/s\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  if (rating) return { kind: 'rating', token: rating[1]! };
  const help = /^\/help\/([a-z0-9-]+)\/?$/.exec(pathname);
  return help ? { kind: 'help', org: help[1]! } : null;
}

/** A public page with the dashapp theme (light or dark, as the visitor's system prefers). */
export function PublicPage({ page }: Readonly<{ page: OpenPage }>) {
  return (
    <ColorModeProvider>
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, sm: 6 }, px: 2 }}>
        <Paper variant="outlined" component="main" sx={{ maxWidth: page.kind === 'help' ? 840 : 560, mx: 'auto', p: { xs: 2, sm: 4 } }}>
          {page.kind === 'help' ? <HelpPage org={page.org} /> : <RatingPage token={page.token} />}
        </Paper>
      </Box>
    </ColorModeProvider>
  );
}
