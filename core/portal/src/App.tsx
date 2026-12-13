import { Box, CssBaseline, Drawer, LinearProgress, ThemeProvider, Typography, useMediaQuery } from '@mui/material';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { AuthProvider, safeNext, useAuth, useIsAdmin } from './auth.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Sidebar, SIDEBAR_WIDTH, type SidebarMode } from './components/Sidebar.tsx';
import { TopBar } from './components/TopBar.tsx';
import { DateProvider } from './dates.tsx';
import { createPortalTheme, type ThemeMode } from './theme.ts';

const DashboardPage = lazy(() => import('./pages/Dashboard.tsx').then((m) => ({ default: m.DashboardPage })));
const StandardsPage = lazy(() => import('./pages/Standards.tsx').then((m) => ({ default: m.StandardsPage })));
const CreateAppPage = lazy(() => import('./pages/CreateApp.tsx').then((m) => ({ default: m.CreateAppPage })));
const ProjectsPage = lazy(() => import('./pages/Projects.tsx').then((m) => ({ default: m.ProjectsPage })));
const ProjectDetailPage = lazy(() => import('./pages/ProjectDetail.tsx').then((m) => ({ default: m.ProjectDetailPage })));
const PortalPage = lazy(() => import('./pages/PortalPage.tsx').then((m) => ({ default: m.PortalPage })));
const ConfigurationPage = lazy(() => import('./pages/Configuration.tsx').then((m) => ({ default: m.ConfigurationPage })));
const IntegrationsPage = lazy(() => import('./pages/Integrations.tsx').then((m) => ({ default: m.IntegrationsPage })));
const IntegrationRequestsPage = lazy(() => import('./pages/IntegrationRequests.tsx').then((m) => ({ default: m.IntegrationRequestsPage })));
const SuperAdminsPage = lazy(() => import('./pages/SuperAdmins.tsx').then((m) => ({ default: m.SuperAdminsPage })));
const ProfilePage = lazy(() => import('./pages/Profile.tsx').then((m) => ({ default: m.ProfilePage })));
const SignInPage = lazy(() => import('./pages/SignIn.tsx').then((m) => ({ default: m.SignInPage })));
const SignUpPage = lazy(() => import('./pages/SignUp.tsx').then((m) => ({ default: m.SignUpPage })));
const OrganizationsPage = lazy(() => import('./pages/Organizations.tsx').then((m) => ({ default: m.OrganizationsPage })));
const OrganizationDetailPage = lazy(() => import('./pages/OrganizationDetail.tsx').then((m) => ({ default: m.OrganizationDetailPage })));
const MyOrganizationsPage = lazy(() => import('./pages/MyOrganizations.tsx').then((m) => ({ default: m.MyOrganizationsPage })));
const AppsPage = lazy(() => import('./pages/Apps.tsx').then((m) => ({ default: m.AppsPage })));

const loading = <LinearProgress aria-label="Loading" />;
/** Home of invited members (non-admins); admins keep the dashboard. */
export const MEMBER_HOME = '/my-organizations';

/** Platform-admin pages: members are sent to their organizations instead (the API answers them 403 anyway). */
function AdminOnly({ children }: Readonly<{ children: ReactNode }>) {
  return useIsAdmin() ? children : <Navigate to={MEMBER_HOME} replace />;
}

/** /signin or /signup after signing in: continue to `?next=` (a safe same-site path) or the home page. */
function AfterSignIn() {
  const [params] = useSearchParams();
  const target = safeNext(params.get('next'));
  useEffect(() => {
    if (target?.kind === 'server') window.location.assign(target.to);
  }, [target?.kind, target?.to]);
  if (target?.kind === 'server') return loading;
  return <Navigate to={target?.to ?? '/'} replace />;
}

/** Signed out: remember where the person was going. */
function ToSignIn() {
  const location = useLocation();
  const path = `${location.pathname}${location.search}`;
  return <Navigate to={path === '/' ? '/signin' : `/signin?next=${encodeURIComponent(path)}`} replace />;
}
const CYCLE: Record<SidebarMode, SidebarMode> = { full: 'icon', icon: 'closed', closed: 'full' };

function stored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const value = localStorage.getItem(key);
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** Sidebar mode (full → icon → closed), saved per browser and toggled with Ctrl+B. */
function useSidebarMode(isMobile: boolean) {
  const [mode, setModeState] = useState<SidebarMode>(() => (isMobile ? 'closed' : stored('portal-sidebar', ['full', 'icon', 'closed'], 'full')));
  const setMode = useCallback((next: SidebarMode) => {
    localStorage.setItem('portal-sidebar', next);
    setModeState(next);
  }, []);
  const cycle = useCallback(() => setModeState((current) => {
    const next = isMobile ? (current === 'closed' ? 'full' : 'closed') : CYCLE[current];
    localStorage.setItem('portal-sidebar', next);
    return next;
  }), [isMobile]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        cycle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cycle]);

  return { mode, setMode, cycle };
}

function SignedInLayout({ mode, onToggleMode }: Readonly<{ mode: ThemeMode; onToggleMode: () => void }>) {
  const { state } = useAuth();
  const location = useLocation();
  const isMobile = useMediaQuery('(max-width: 899px)');
  const sidebar = useSidebarMode(isMobile);
  if (state.status !== 'signedIn') return null;

  const docked = !isMobile && sidebar.mode !== 'closed';
  const offset = docked ? SIDEBAR_WIDTH[sidebar.mode] : 0;

  return (
    <>
      {isMobile ? (
        <Drawer open={sidebar.mode !== 'closed'} onClose={() => sidebar.setMode('closed')} slotProps={{ paper: { sx: { borderRadius: 0 } } }}>
          <Sidebar mode="full" onModeChange={() => sidebar.setMode('closed')} onNavigate={() => sidebar.setMode('closed')} />
        </Drawer>
      ) : (
        docked && (
          <Box sx={{ position: 'fixed', inset: '0 auto 0 0', zIndex: 2 }}>
            <Sidebar mode={sidebar.mode} onModeChange={sidebar.setMode} />
          </Box>
        )
      )}
      <Box sx={{ ml: `${offset}px`, minHeight: '100vh', transition: 'margin 200ms ease', '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }}>
        <TopBar user={state.user} mode={mode} onToggleMode={onToggleMode} sidebarMode={sidebar.mode} onCycleSidebar={sidebar.cycle} />
        <Box component="main" sx={{ p: { xs: 1.5, md: 2.5 } }}>
          <ErrorBoundary key={location.pathname}>
            <Suspense fallback={loading}>
              <Routes>
                <Route path="/" element={<AdminOnly><DashboardPage /></AdminOnly>} />
                <Route path="/organizations" element={<AdminOnly><OrganizationsPage /></AdminOnly>} />
                <Route path="/organizations/:slug" element={<AdminOnly><OrganizationDetailPage /></AdminOnly>} />
                <Route path="/standards" element={<AdminOnly><StandardsPage /></AdminOnly>} />
                <Route path="/create" element={<AdminOnly><CreateAppPage /></AdminOnly>} />
                <Route path="/projects" element={<AdminOnly><ProjectsPage /></AdminOnly>} />
                <Route path="/projects/:id" element={<AdminOnly><ProjectDetailPage /></AdminOnly>} />
                <Route path="/projects/:id/portal/:portal" element={<AdminOnly><PortalPage /></AdminOnly>} />
                <Route path="/config" element={<AdminOnly><ConfigurationPage /></AdminOnly>} />
                <Route path="/integrations" element={<AdminOnly><IntegrationsPage /></AdminOnly>} />
                <Route path="/integration-requests" element={<AdminOnly><IntegrationRequestsPage /></AdminOnly>} />
                <Route path={MEMBER_HOME} element={<MyOrganizationsPage />} />
                <Route path="/apps" element={<AppsPage />} />
                <Route path="/super-admins" element={<AdminOnly><SuperAdminsPage /></AdminOnly>} />
                <Route path="/profile" element={<ProfilePage />} />
                <Route path="/signin" element={<AfterSignIn />} />
                <Route path="/signup" element={<AfterSignIn />} />
                <Route path="*" element={<Typography>Page not found.</Typography>} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </Box>
      </Box>
    </>
  );
}

function PortalRoutes({ mode, onToggleMode }: Readonly<{ mode: ThemeMode; onToggleMode: () => void }>) {
  const { state } = useAuth();
  if (state.status === 'loading') return loading;
  if (state.status === 'signedIn') return <SignedInLayout mode={mode} onToggleMode={onToggleMode} />;
  return (
    <Suspense fallback={loading}>
      <Routes>
        <Route path="/signin" element={<SignInPage />} />
        <Route path="/signup" element={<SignUpPage />} />
        <Route path="*" element={<ToSignIn />} />
      </Routes>
    </Suspense>
  );
}

export function App() {
  const [mode, setMode] = useState<ThemeMode>(() => stored('portal-theme', ['light', 'dark'], 'light'));
  const theme = useMemo(() => createPortalTheme(mode), [mode]);

  const toggleMode = () => {
    const next = mode === 'dark' ? 'light' : 'dark';
    localStorage.setItem('portal-theme', next);
    setMode(next);
  };

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <DateProvider>
        <AuthProvider>
          <PortalRoutes mode={mode} onToggleMode={toggleMode} />
        </AuthProvider>
      </DateProvider>
    </ThemeProvider>
  );
}
