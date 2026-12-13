/**
 * Files sent with every email of the template (images, up to 25 MB each, at most 10). Saved as soon as one is added
 * or removed. Duncit's `AttachmentsSection` (videos are not taken: the file store keeps images and documents only).
 */
import { Card, fileSize, fileUrl, notifyError, uploadFile, usePortal } from '@dashapp/platform-ui';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Typography from '@mui/material/Typography';
import { useRef, useState, type ChangeEvent } from 'react';
import type { TemplateFile } from './api.ts';

const MAX_MB = 25;
const MAX = 10;

type Change = { attachmentIds?: string[]; addAttachments?: string[] };

export function AttachmentsSection({ attachments, busy, onChange }: Readonly<{ attachments: readonly TemplateFile[]; busy: boolean; onChange: (change: Change) => Promise<boolean> }>) {
  const { org } = usePortal();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const add = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return notifyError('Only image files are sent with a template.');
    if (file.size > MAX_MB * 1024 * 1024) return notifyError(`Max ${MAX_MB} MB per attachment. Compress and try again.`);
    setUploading(true);
    try {
      const f = await uploadFile(org.slug, file, { module: 'email-templates', field: 'attachments' });
      await onChange({ addAttachments: [f.id] });
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Uploading failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Card
      title="Attachments"
      action={(
        <>
          <input ref={input} type="file" accept="image/*" hidden aria-label="Attachment file" onChange={(e) => void add(e)} />
          <Button size="small" startIcon={<AttachFileIcon />} disabled={busy || uploading || attachments.length >= MAX} onClick={() => input.current?.click()}>
            {uploading ? 'Uploading…' : 'Add file'}
          </Button>
        </>
      )}
    >
      <Typography variant="body2" color="text.secondary">Images sent with every email of this template. Only image files are attached; max {MAX_MB} MB per attachment, {MAX} at most.</Typography>
      {attachments.length > 0 && (
        <List dense aria-label="Attachments">
          {attachments.map((a) => (
            <ListItem
              key={a.id}
              secondaryAction={<IconButton edge="end" size="small" aria-label={`Remove ${a.name}`} disabled={busy} onClick={() => void onChange({ attachmentIds: attachments.filter((x) => x.id !== a.id).map((x) => x.id) })}><DeleteOutlineIcon fontSize="small" /></IconButton>}
            >
              <ListItemText primary={<Link href={fileUrl(org.slug, a.id)} target="_blank" rel="noopener">{a.name}</Link>} secondary={`${a.mime} · ${fileSize(a.size)}`} />
            </ListItem>
          ))}
        </List>
      )}
    </Card>
  );
}
