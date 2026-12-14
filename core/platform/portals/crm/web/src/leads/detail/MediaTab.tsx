/**
 * The lead page's "Logos & Images" tab (Duncit's lead media): two groups, Logos (up to 10) and Images (up to 50),
 * each a grid with upload and progress, preview, rename, move to the other group, replace and delete. PNG, JPEG,
 * WebP and GIF up to 8 MB (the engine refuses SVG, which can carry scripts).
 */
import { ImageLibrary, Loading, Problem, useApi, usePortal, type LibraryImage } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { changeMedia, deleteMedia, engineReplacePath, engineUploadPath, mediaPath, sendImage, type MediaGroup } from './tabsApi.ts';

const SIZE_MB = 8;
const LABEL: Record<string, string> = { logo: 'Logos', image: 'Images' };

export function MediaTab({ leadId }: Readonly<{ leadId: string }>) {
  const { org } = usePortal();
  const data = useApi<{ groups: MediaGroup[] }>(mediaPath(org.slug, leadId));
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const groups = data.data!.groups;
  const labelOf = (id: string) => groups.find((g) => g.id === id)?.label ?? LABEL[id] ?? id;
  const idOf = (label: string | null) => groups.find((g) => g.label === label)?.id ?? label ?? '';
  return (
    <Stack spacing={3}>
      {groups.map((g) => {
        const images: LibraryImage[] = g.items.map((i) => ({ id: i.id, url: i.url, name: i.name, group: labelOf(i.group), size: i.file.size }));
        const others = groups.filter((o) => o.id !== g.id).map((o) => o.label);
        return (
          <Stack key={g.id} component="section" aria-label={g.label} spacing={1}>
            <Typography variant="subtitle1" component="h3">{g.label} <Typography component="span" variant="body2" color="text.secondary">({g.items.length} of {g.max})</Typography></Typography>
            <ImageLibrary
              images={images}
              groups={[g.label, ...others]}
              limit={g.max}
              maxSizeMb={SIZE_MB}
              onUpload={async (file, _group, progress) => {
                await sendImage(engineUploadPath(org.slug, leadId, g.id, file.name.slice(0, 120)), file, progress);
                data.reload();
              }}
              onRename={async (image, name) => { await changeMedia(org.slug, leadId, image.id, { name }); data.reload(); }}
              onMove={async (image, group) => {
                const to = idOf(group);
                if (to && to !== g.id) await changeMedia(org.slug, leadId, image.id, { group: to });
                data.reload();
              }}
              onReplace={async (image, file) => { await sendImage(engineReplacePath(org.slug, leadId, image.id), file, () => undefined); data.reload(); }}
              onDelete={async (image) => { await deleteMedia(org.slug, leadId, image.id); data.reload(); }}
            />
          </Stack>
        );
      })}
    </Stack>
  );
}
