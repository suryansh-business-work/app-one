/** A component as code: its HTML, CSS and script with a preview beside them, for someone who writes them by hand. */
import { FormDialog, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useMemo, useState } from 'react';
import { documentPath, post, put, siteApi, txt, type DesignDocument, type Rec } from '../api.ts';
import { Loaded, Toggle, useSite } from '../common.tsx';
import { parseBlocks, previewDocument } from './blocks.ts';
import { cssProblem, htmlProblem } from './code.ts';
import { CodeField } from './CodeField.tsx';
import { useLive } from './live.ts';

type Code = { html: string; css: string; js: string };

export function CodeDialog({ component, onClose, onSaved }: Readonly<{ component: Rec; onClose: () => void; onSaved: () => void }>) {
  const { org } = useSite();
  const path = documentPath('fragments', component.id);
  const state = useApi<DesignDocument>(siteApi(org, path));
  const [typed, setTyped] = useState<Partial<Code>>({});
  const [live, setLive] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const doc = state.data;
  const code: Code = { html: typed.html ?? doc?.draft.html ?? '', css: typed.css ?? doc?.draft.css ?? '', js: typed.js ?? doc?.draft.js ?? '' };
  const set = (key: keyof Code) => (value: string) => { setErrors({}); setTyped((t) => ({ ...t, [key]: value })); };
  const broken = cssProblem(code.css) ?? htmlProblem(code.html);
  return (
    <FormDialog title={`Code of ${txt(component, 'name')}`} maxWidth="lg" submitLabel={live ? 'Save and publish' : 'Save draft'} onClose={onClose} onFieldErrors={setErrors} disabled={!doc || !!broken}
      onSubmit={async () => {
        const { canEditCode, updatedAt } = doc!; // Saving is off until the component is here.
        await put(org, `${path}/draft`, { blocks: '', html: code.html, css: code.css, ...(canEditCode ? { js: code.js } : {}), baseUpdatedAt: updatedAt });
        if (live) await post(org, `${path}/publish`);
        onSaved();
      }}>
      <Loaded state={state}>
        {(d) => (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '1fr 1fr' }, gap: 2 }}>
            <Stack spacing={1.5}>
              {parseBlocks(d.draft.blocks).length > 0 && <Alert severity="info">This component is made of blocks. Saving its code turns it into one HTML block.</Alert>}
              <CodeField label="HTML" value={code.html} onChange={set('html')} code="html" error={errors.html} height={220} />
              <CodeField label="CSS" value={code.css} onChange={set('css')} code="css" error={errors.css} height={160} />
              {d.canEditCode
                ? <CodeField label="Script" value={code.js} onChange={set('js')} code="script" error={errors.js} height={120} help="Runs on the live site only, never in this preview" />
                : <Alert severity="info">Only the organization's owners and admins can change a design's script.</Alert>}
              <Toggle label="Publish it at once" checked={live} onChange={setLive} />
            </Stack>
            <Preview doc={d} code={code} />
          </Box>
        )}
      </Loaded>
    </FormDialog>
  );
}

function Preview({ doc, code }: Readonly<{ doc: DesignDocument; code: Code }>) {
  const { drawn } = useLive(code.html, doc.site.id ?? null, doc.record);
  const html = useMemo(
    () => previewDocument({ html: code.html, css: code.css, siteCss: doc.site.css, fontsHref: doc.site.fontsHref, fontUrls: doc.site.fontUrls, components: doc.components, live: drawn }),
    [code.html, code.css, doc, drawn],
  );
  return <iframe title="Preview" sandbox="" srcDoc={html} style={{ display: 'block', width: '100%', height: '100%', minHeight: 420, border: 0, background: '#fff' }} />;
}
