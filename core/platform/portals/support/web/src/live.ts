/** Live updates of Support's pages: reload when the records on screen change, and a sound for what needs someone now. */
import { useOrgStream, type RecordEvent } from '@dashapp/platform-ui';
import { useEffect, useRef } from 'react';

const WAIT_MS = 400;

/**
 * Calls `reload` shortly after a record of `modules` changed (once for many changes together), and after the
 * connection was lost. `only` narrows it to some records.
 */
export function useLiveReload(modules: readonly string[], reload: () => void, only: (e: RecordEvent) => boolean = () => true) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => () => clearTimeout(timer.current), []);
  useOrgStream(
    {
      record: (data) => {
        const e = data as RecordEvent;
        if (!modules.includes(e.module) || !only(e)) return;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => latest.current(), WAIT_MS);
      },
    },
    { onResync: () => latest.current() },
  );
}

/** A short sound. Browsers without audio, or a page nobody clicked yet, stay silent. */
export function chime() {
  if (typeof AudioContext === 'undefined') return;
  const audio = new AudioContext();
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.frequency.value = 880;
  volume.gain.value = 0.08;
  tone.connect(volume).connect(audio.destination);
  tone.onended = () => void audio.close();
  tone.start();
  tone.stop(audio.currentTime + 0.18);
}
