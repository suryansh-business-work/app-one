import createCache from '@emotion/cache';
import { CacheProvider } from '@emotion/react';
import { Button, CssBaseline, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Snackbar, ThemeProvider, useMediaQuery } from '@mui/material';
import { Component, useMemo, useState, type ReactNode } from 'react';
import type { Bridge } from '../shared/commands.ts';
import { t } from '../shared/texts.ts';
import { BridgeProvider, useApp, useCall, useMaybeApp } from './bridge.tsx';
import { Page, Waiting } from './kit/layout.tsx';
import { ConsentPage } from './pages/ConsentPage.tsx';
import { PermissionsPage } from './pages/Permissions.tsx';
import { WaitPage } from './pages/WaitPage.tsx';
import { Shell } from './Shell.tsx';
import { SignInPage } from './signin/SignInPage.tsx';
import { themes } from './theme.ts';

/** The window. Its styles carry the nonce of this load, the only inline styles the security policy accepts. */
export function App({ bridge, nonce }: Readonly<{ bridge: Bridge; nonce: string }>) {
  const cache = useMemo(() => createCache({ key: 'dash', nonce }), [nonce]);
  // The main process sets the person's choice for the whole window, so the system's question has the answer.
  const dark = useMediaQuery('(prefers-color-scheme: dark)', { noSsr: true });
  return (
    <CacheProvider value={cache}>
      <ThemeProvider theme={themes[dark ? 'dark' : 'light']}>
        <CssBaseline />
        <CrashGuard>
          <BridgeProvider bridge={bridge}><Screens /></BridgeProvider>
        </CrashGuard>
      </ThemeProvider>
    </CacheProvider>
  );
}

function Screens() {
  if (!useMaybeApp()) return <main id="content"><Waiting /></main>;
  return <><Screen /><ToldLine /><ClosingDialog /></>;
}

const SEEN = 'permissions-seen';

function Screen() {
  const { phase, permissions } = useApp();
  const missing = permissions.filter(({ state }) => state === 'missing').map(({ kind }) => kind).join(',');
  const [seen, setSeen] = useState(() => localStorage.getItem(SEEN));
  if (phase === 'signed-out') return <SignInPage />;
  if (phase === 'waiting') return <WaitPage />;
  if (phase === 'consent') return <ConsentPage />;
  if (!missing || missing === seen) return <Shell />;
  // Asked once for each set of missing rights; afterwards they are in the settings.
  const go = () => {
    localStorage.setItem(SEEN, missing);
    setSeen(missing);
  };
  return <PermissionsPage onContinue={go} />;
}

/** What the app did by itself, also for screen readers. */
function ToldLine() {
  const { told } = useApp();
  const [closed, setClosed] = useState(0);
  if (!told) return null;
  return (
    <Snackbar
      key={told.at} open={told.at !== closed} message={told.text} autoHideDuration={8000} sx={{ mb: { xs: 8, md: 0 } }}
      onClose={(_, reason) => {
        if (reason !== 'clickaway') setClosed(told.at);
      }}
    />
  );
}

/** The person closes the window while time is recorded. */
function ClosingDialog() {
  const { closing } = useApp();
  const call = useCall();
  const answer = (choice: 'background' | 'quit' | 'stay') => void call('closing.answer', { answer: choice }).catch(() => {});
  return (
    <Dialog open={closing} onClose={() => answer('stay')} aria-labelledby="closing-title" maxWidth="xs" fullWidth>
      <DialogTitle id="closing-title">{t('closing.title')}</DialogTitle>
      <DialogContent><DialogContentText>{t('closing.text')}</DialogContentText></DialogContent>
      <DialogActions>
        <Button variant="contained" autoFocus onClick={() => answer('background')}>{t('closing.background')}</Button>
        <Button onClick={() => answer('quit')}>{t('closing.quit')}</Button>
        <Button variant="text" onClick={() => answer('stay')}>{t('closing.stay')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** A mistake in the window must not look like the end of the recording, which goes on in the main process. */
class CrashGuard extends Component<Readonly<{ children: ReactNode }>, { crashed: boolean }> {
  override state = { crashed: false };

  static getDerivedStateFromError(): { crashed: boolean } {
    return { crashed: true };
  }

  override render(): ReactNode {
    if (!this.state.crashed) return this.props.children;
    return (
      <main id="content">
        <Page title={t('app.crashed')} text={t('app.crashedHint')} actions={<Button variant="contained" onClick={() => this.setState({ crashed: false })}>{t('app.reload')}</Button>}>{null}</Page>
      </main>
    );
  }
}
