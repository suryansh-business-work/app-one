import { LinearProgress } from '@mui/material';
import { useEffect } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { safeNext } from '../auth.tsx';

/** After signing in: continue to `?next=` (a safe same-site path) or to `home`. */
export function AfterSignIn({ home = '/' }: Readonly<{ home?: string }>) {
  const [params] = useSearchParams();
  const target = safeNext(params.get('next'));
  useEffect(() => {
    if (target?.kind === 'server') window.location.assign(target.to);
  }, [target?.kind, target?.to]);
  if (target?.kind === 'server') return <LinearProgress aria-label="Loading" />;
  return <Navigate to={target?.to ?? home} replace />;
}
