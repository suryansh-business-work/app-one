/**
 * The preview (rendered as it is sent, 600 ms after the last keystroke, desktop or phone, full screen) and the
 * variables (found in the template, available to it, their default values and the declared list), as tabs kept in
 * `?selectedtab=`. Duncit's `PreviewVariablesPane`.
 */
import { HtmlPreview, useDebounced, usePortal, UrlTabs } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Paper from '@mui/material/Paper';
import { useEffect, useMemo, useState } from 'react';
import { renderMjml, type Rendered, type Variable } from './api.ts';
import { VariablesPanel } from './VariablesPanel.tsx';

type Props = Readonly<{
  name: string;
  mjml: string;
  available: readonly Variable[];
  declared: readonly Variable[];
  values: Record<string, string>;
  onDeclared: (list: Variable[]) => void;
}>;

export function PreviewPane({ name, mjml, available, declared, values, onDeclared }: Props) {
  const { org } = usePortal();
  const input = useMemo(() => JSON.stringify({ mjml, values }), [mjml, values]);
  const debounced = useDebounced(input, 600);
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const { mjml: source, values: vars } = JSON.parse(debounced) as { mjml: string; values: Record<string, string> };
    const ctl = new AbortController();
    setLoading(true);
    renderMjml(org.slug, source, vars, ctl.signal)
      .then((r) => { setRendered(r); setFailure(null); })
      .catch((e: unknown) => { if (!ctl.signal.aborted) setFailure(e instanceof Error ? e.message : 'The preview failed'); })
      .finally(() => { if (!ctl.signal.aborted) setLoading(false); });
    return () => ctl.abort();
  }, [debounced, org.slug]);

  const errors = rendered?.errors ?? [];
  const detected = rendered?.detectedVariables ?? [];

  return (
    <Paper variant="outlined" sx={{ p: 1.5, minWidth: 0 }}>
      <UrlTabs
        label="Preview and variables"
        items={[
          {
            value: 'preview', label: 'Preview',
            content: (
              <>
                {errors.length > 0 && rendered?.html && <Alert severity="warning" sx={{ mb: 1 }}>{errors.length} MJML issue(s): {errors.slice(0, 3).join('; ')}</Alert>}
                <HtmlPreview
                  html={rendered?.html ?? ''}
                  title={`Preview · ${name || 'Untitled'}`}
                  loading={loading && !rendered}
                  error={failure ?? (rendered && !rendered.html ? errors.slice(0, 3).join('; ') || 'MJML produced no output' : null)}
                  height={560}
                />
              </>
            ),
          },
          {
            value: 'variables', label: 'Variables', count: detected.length || null,
            content: <VariablesPanel detected={detected} available={available} declared={declared} values={values} onDeclared={onDeclared} />,
          },
        ]}
      />
    </Paper>
  );
}
