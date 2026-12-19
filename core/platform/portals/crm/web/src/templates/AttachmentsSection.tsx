/**
 * Files sent with every email of the template: image or video files, up to 25 MB each and 10 in all. Each is saved as
 * soon as it is added or removed and shows as a tag that links to the file. Images go with the email as attached
 * files; videos (which the CRM keeps itself, see `server/src/templates/videos.rs`) go as a link in the email, since
 * the mail outbox takes image files only.
 */
import { fileSize, notifyError, uploadFile, usePortal } from '@dashapp/platform-ui';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import Close from '@mui/icons-material/Close';
import ImageIcon from '@mui/icons-material/ImageOutlined';
import VideoFileIcon from '@mui/icons-material/VideoFileOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import { listVideos, removeVideo, uploadVideo, type TemplateFile, type TemplateVideo } from './api.ts';

export const MAX_MB = 25;
export const MAX = 10;
export const ONLY_IMAGE_OR_VIDEO = 'Only image or video files are allowed.';
export const TOO_LARGE = 'Max 25MB per attachment.';

type Change = { attachmentIds?: string[]; addAttachments?: string[] };

/** Why a file cannot be attached, or null. */
export function attachmentProblem(file: File): string | null {
  const mime = file.type || '';
  if (!mime.startsWith('image/') && !mime.startsWith('video/')) return ONLY_IMAGE_OR_VIDEO;
  if (file.size > MAX_MB * 1024 * 1024) return TOO_LARGE;
  return null;
}

type Props = Readonly<{
  templateId: string;
  attachments: readonly TemplateFile[];
  busy: boolean;
  onChange: (change: Change) => Promise<boolean>;
}>;

export function AttachmentsSection({ templateId, attachments, busy, onChange }: Props) {
  const { org } = usePortal();
  const input = useRef<HTMLInputElement>(null);
  const [videos, setVideos] = useState<TemplateVideo[]>([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const total = attachments.length + videos.length;

  useEffect(() => {
    let live = true;
    listVideos(org.slug, templateId).then((r) => { if (live) setVideos(r.videos); }).catch(() => { /* No videos to show. */ });
    return () => { live = false; };
  }, [org.slug, templateId]);

  const add = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    const problem = attachmentProblem(file);
    if (problem) return setError(problem);
    setUploading(true);
    try {
      if (file.type.startsWith('video/')) {
        setProgress(0);
        const v = await uploadVideo(org.slug, templateId, file, setProgress);
        setVideos((list) => [...list, v]);
      } else {
        const f = await uploadFile(org.slug, file, { module: 'email-templates', field: 'attachments' });
        await onChange({ addAttachments: [f.id] });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Uploading failed');
    } finally {
      setUploading(false);
      setProgress(null);
    }
  };

  const dropVideo = async (v: TemplateVideo) => {
    try {
      await removeVideo(org.slug, templateId, v.id);
      setVideos((list) => list.filter((x) => x.id !== v.id));
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Removing failed');
    }
  };

  const chip = (key: string, name: string, url: string, detail: string, icon: ReactElement, onDelete: () => void) => (
    <Stack key={key} direction="row" spacing={1} sx={{ alignItems: 'center', border: 1, borderColor: 'divider', borderRadius: 1, pl: 1, minHeight: 36, maxWidth: '100%', color: 'text.secondary' }}>
      {icon}
      <Link variant="body2" href={url} target="_blank" rel="noopener noreferrer" color="text.primary" noWrap title={detail}>{name || url.split('/').pop()}</Link>
      <IconButton size="small" aria-label={`Remove ${name}`} disabled={busy || uploading} onClick={onDelete}><Close fontSize="small" /></IconButton>
    </Stack>
  );

  return (
    <Box component="section" aria-label="Attachments" sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, bgcolor: 'background.paper' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: total ? 1 : 0 }}>
        <AttachFileIcon fontSize="small" color="action" />
        <Box sx={{ flex: 1 }}>
          <Typography component="h2" variant="subtitle2">Attachments</Typography>
          <Typography variant="caption" color="text.secondary">
            Image or video, sent with every email that uses this template (max {MAX_MB}MB each, {MAX} at most). Videos go as a link in the email.
          </Typography>
        </Box>
        <Button
          size="small" variant="outlined" disabled={busy || uploading || total >= MAX} onClick={() => input.current?.click()}
          startIcon={uploading ? <CircularProgress size={14} /> : <AttachFileIcon />}
        >
          {uploading ? `Uploading…${progress !== null ? ` ${Math.round(progress * 100)}%` : ''}` : 'Add file'}
        </Button>
        <input ref={input} type="file" accept="image/*,video/*" hidden aria-label="Attachment file" onChange={(e) => void add(e)} />
      </Stack>
      {error && <Alert severity="error" sx={{ mt: 1 }} onClose={() => setError(null)}>{error}</Alert>}
      {total > 0 && (
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', mt: 1 }} aria-label="Attached files">
          {attachments.map((a) => chip(a.id, a.name, a.url, `${a.mime} · ${fileSize(a.size)}`, <ImageIcon />, () => void onChange({ attachmentIds: attachments.filter((x) => x.id !== a.id).map((x) => x.id) })))}
          {videos.map((v) => chip(v.id, v.name, v.url, `${v.mime} · ${fileSize(v.size)} · sent as a link`, <VideoFileIcon />, () => void dropVideo(v)))}
        </Stack>
      )}
    </Box>
  );
}
