/** A component as code: its HTML, CSS and script with a preview beside them, for someone who writes them by hand. */
import { FormDialog, FormSwitch, useApi, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useMemo } from 'react';
import { documentPath, post, put, siteApi, txt, type DesignDocument, type Rec } from '../api.ts';
import { Loaded, useSite } from '../common.tsx';
import { componentCodeSchema } from '../schemas.ts';
import { parseBlocks, previewDocument } from './blocks.ts';
import { cssProblem, htmlProblem } from './code.ts';
import { FormCode } from './CodeField.tsx';
import { useLive } from './live.ts';

export function CodeDialog({ component, onClose, onSaved }: Readonly<{ component: Rec; onClose: () => void; onSaved: () => void }>) {
  const { org } = useSite();
  const path = documentPath('fragments', component.id);
  const state = useApi<DesignDocument>(siteApi(org, path));
  const doc = state.data;
  const form = useSchemaForm(componentCodeSchema, {
    defaultValues: { html: '', css: '', js: '', live: false },
    values: doc ? { html: doc.draft.html, css: doc.draft.css, js: doc.draft.js, live: false } : undefined,
    onSubmit: async ({ html, css, js, live }) => {
      const { canEditCode, updatedAt } = doc!; // Saving is off until the component is here.
      await put(org, `${path}/draft`, { blocks: '', html, css, ...(canEditCode ? { js } : {}), baseUpdatedAt: updatedAt });
      if (live) await post(org, `${path}/publish`);
      onSaved();
    },
  });
  const [html, css, live] = form.watch(['html', 'css', 'live']);
  return (
    <FormDialog title={`Code of ${txt(component, 'name')}`} maxWidth="lg" submitLabel={live ? 'Save and publish' : 'Save draft'} onClose={onClose} disabled={!doc || !!(cssProblem(css) ?? htmlProblem(html))} form={form}>
      <Loaded state={state}>
        {(d) => (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '1fr 1fr' }, gap: 2 }}>
            <Stack spacing={1.5}>
              {parseBlocks(d.draft.blocks).length > 0 && <Alert severity="info">This component is made of blocks. Saving its code turns it into one HTML block.</Alert>}
              <FormCode name="html" label="HTML" code="html" height={220} />
              <FormCode name="css" label="CSS" code="css" height={160} />
              {d.canEditCode
                ? <FormCode name="js" label="Script" code="script" height={120} help="Runs on the live site only, never in this preview" />
                : <Alert severity="info">Only the organization's owners and admins can change a design's script.</Alert>}
              <FormSwitch name="live" label="Publish it at once" />
            </Stack>
            <Preview doc={d} html={html} css={css} />
          </Box>
        )}
      </Loaded>
    </FormDialog>
  );
}

function Preview({ doc, html, css }: Readonly<{ doc: DesignDocument; html: string; css: string }>) {
  const { drawn } = useLive(html, doc.site.id ?? null, doc.record);
  const page = useMemo(
    () => previewDocument({ html, css, siteCss: doc.site.css, fontsHref: doc.site.fontsHref, fontUrls: doc.site.fontUrls, components: doc.components, live: drawn }),
    [html, css, doc, drawn],
  );
  return <iframe title="Preview" sandbox="" srcDoc={page} style={{ display: 'block', width: '100%', height: '100%', minHeight: 420, border: 0, background: '#fff' }} />;
}
