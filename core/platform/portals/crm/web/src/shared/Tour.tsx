/**
 * A short guided tour: a popover beside each step's element in turn, with Back, Next and Done. Shown once per person
 * and browser (`useTour(key)` remembers it in localStorage); "Start tour" replays it. Built here because
 * `@dashapp/platform-ui` has no tour yet.
 */
import Button from '@mui/material/Button';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState, type RefObject } from 'react';

export type TourStep = { target: RefObject<HTMLElement | null>; title: string; body: string };

const KEY = 'dashapp.tour.';

function seen(key: string): boolean {
  try {
    return localStorage.getItem(KEY + key) === 'done';
  } catch {
    return true;
  }
}

/** The tour's open step (null: closed), opened by itself on a person's first visit. */
export function useTour(key: string): { step: number | null; start: () => void; go: (step: number | null) => void } {
  const [step, setStep] = useState<number | null>(null);
  useEffect(() => { if (!seen(key)) setStep(0); }, [key]);
  const go = useCallback((next: number | null) => {
    if (next === null) {
      try { localStorage.setItem(KEY + key, 'done'); } catch { /* private mode: show it again next time */ }
    }
    setStep(next);
  }, [key]);
  return { step, start: () => setStep(0), go };
}

export function Tour({ steps, step, go }: Readonly<{ steps: readonly TourStep[]; step: number | null; go: (step: number | null) => void }>) {
  const current = step === null ? null : steps[step];
  const anchor = current?.target.current ?? null;
  if (!current || !anchor) return null;
  const last = step === steps.length - 1;
  return (
    <Popover
      open
      anchorEl={anchor}
      onClose={() => go(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{ paper: { role: 'dialog', 'aria-label': current.title, sx: { p: 2, maxWidth: 340 } } }}
    >
      <Stack spacing={1}>
        <Typography variant="caption" color="text.secondary">{`Step ${step! + 1} of ${steps.length}`}</Typography>
        <Typography variant="subtitle2">{current.title}</Typography>
        <Typography variant="body2">{current.body}</Typography>
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          <Button size="small" color="inherit" onClick={() => go(null)}>Skip</Button>
          {step! > 0 && <Button size="small" onClick={() => go(step! - 1)}>Back</Button>}
          <Button size="small" variant="contained" onClick={() => go(last ? null : step! + 1)}>{last ? 'Done' : 'Next'}</Button>
        </Stack>
      </Stack>
    </Popover>
  );
}
