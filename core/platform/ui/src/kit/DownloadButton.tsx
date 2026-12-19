import Button, { type ButtonProps } from '@mui/material/Button';
import { useState } from 'react';
import { errorMessage, requestFile } from '../api.ts';
import { notifyError } from '../feedback/notify.tsx';
import { downloadBlob } from '../table/model.ts';

/**
 * Saves a file the server makes (`path`) as `fileName`. When the server refuses, its reason is shown as a message
 * instead of a page of JSON, and the button can be pressed again.
 */
export function DownloadButton({ path, fileName, ...button }: Readonly<Omit<ButtonProps, 'onClick' | 'href'> & { path: string; fileName: string }>) {
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      downloadBlob(await requestFile(path), fileName);
    } catch (error) {
      notifyError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return <Button color="inherit" {...button} loading={busy} onClick={() => void save()} />;
}
