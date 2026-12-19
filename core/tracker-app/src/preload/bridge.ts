import type { IpcRenderer, IpcRendererEvent } from 'electron';
// Only names and types: the schemas, and with them Yup, stay out of the preload script.
import { CALL_CHANNEL, STATE_CHANNEL } from '../shared/channels.ts';
import type { Bridge } from '../shared/commands.ts';
import type { Snapshot } from '../shared/state.ts';

/** The two things a window can do: ask for something by name, and hear of a new state. Neither gives it Electron itself. */
export const bridge = (ipc: Pick<IpcRenderer, 'invoke' | 'on' | 'off'>): Bridge => ({
  call: (command, payload) => ipc.invoke(CALL_CHANNEL, command, payload) as ReturnType<Bridge['call']>,
  onState: (listener) => {
    const hear = (_: IpcRendererEvent, state: Snapshot) => listener(state);
    ipc.on(STATE_CHANNEL, hear);
    return () => {
      ipc.off(STATE_CHANNEL, hear);
    };
  },
});
