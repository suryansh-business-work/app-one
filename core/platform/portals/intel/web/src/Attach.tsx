/** Reads files into a question. Only their text is sent, and only to answer in this chat. */
import { errorMessage, notifyError } from '@dashapp/platform-ui';
import AttachFileOutlined from '@mui/icons-material/AttachFileOutlined';
import IconButton from '@mui/material/IconButton';
import { useState } from 'react';
import type { FileInput } from './api.ts';
import { fileText, READS } from './fileText.ts';

/** What the server takes with one question. */
const MAX_FILES = 5;
const MAX_TEXT = 40_000;
const LIMIT = `A question takes ${MAX_FILES} files with ${MAX_TEXT.toLocaleString()} characters together.`;

export function Attach({ disabled, files, onFiles }: Readonly<{ disabled: boolean; files: FileInput[]; onFiles: (files: FileInput[]) => void }>) {
  const [reading, setReading] = useState(false);
  const read = async (chosen: File[]) => {
    setReading(true);
    const all = [...files];
    let room = MAX_TEXT - all.reduce((n, f) => n + f.text.length, 0);
    for (const file of chosen) {
      if (all.length === MAX_FILES || room <= 0) {
        notifyError(`${file.name} was not added. ${LIMIT}`);
        break;
      }
      try {
        const text = await fileText(file);
        if (text.length > room) notifyError(`Only the start of ${file.name} was read. ${LIMIT}`);
        all.push({ name: file.name, text: text.slice(0, room) });
        room -= text.length;
      } catch (e) {
        notifyError(errorMessage(e));
      }
    }
    onFiles(all);
    setReading(false);
  };
  return (
    <IconButton component="label" aria-label={reading ? 'Reading…' : 'Add files'} disabled={disabled || reading}>
      <AttachFileOutlined />
      <input
        hidden type="file" multiple accept={READS} aria-label="Files for the question" disabled={disabled || reading}
        onChange={(e) => {
          const chosen = [...e.target.files!];
          e.target.value = ''; // the same file can be chosen again
          void read(chosen);
        }}
      />
    </IconButton>
  );
}
