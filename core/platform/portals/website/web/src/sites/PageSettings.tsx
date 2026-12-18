/** A page's settings: its address, how search results and shared links show it, its header and footer, its own head code. */
import { check, FormDialog, useApi } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { documentPath, put, siteApi, txt, updateRecord, type DesignDocument, type Rec } from '../api.ts';
import { Field, Row, strings, Toggle, useSite } from '../common.tsx';
import { ImageField } from '../images/Images.tsx';
import { pageSettingsSchema, type PageSettingsForm } from '../schemas.ts';

const TEXTS = ['title', 'path', 'seoTitle', 'metaDescription', 'ogImageUrl', 'ogTitle', 'ogDescription', 'keywords', 'jsonLd', 'canonicalUrl', 'owner', 'lastReviewed'] as const;

const formOf = (page: Rec): PageSettingsForm => ({
  ...(Object.fromEntries(TEXTS.map((key) => [key, txt(page, key)])) as Record<(typeof TEXTS)[number], string>),
  noindex: page.values.noindex === true,
  inNavigation: page.values.inNavigation === true,
  showHeader: page.values.showHeader !== false,
  showFooter: page.values.showFooter !== false,
});

/** Roughly what a search engine shows for the page. */
function SearchPreview({ site, form }: Readonly<{ site: Rec; form: PageSettingsForm }>) {
  const title = form.seoTitle || form.title || txt(site, 'seoTitle') || txt(site, 'name');
  const text = form.metaDescription || txt(site, 'seoDescription');
  return (
    <Paper variant="outlined" component="section" aria-label="Search result" sx={{ p: 1.5, overflowWrap: 'anywhere' }}>
      <Typography variant="caption" color="text.secondary">{strings(site.values.domains)[0] ?? 'example.com'}{form.path}</Typography>
      <Typography variant="subtitle1" component="p" sx={{ fontWeight: 600 }}>{title}</Typography>
      <Typography variant="body2" color="text.secondary">{text || 'No description: search engines pick a line from the page.'}</Typography>
    </Paper>
  );
}

export function PageSettings({ page, site, onClose, onSaved }: Readonly<{ page: Rec; site: Rec; onClose: () => void; onSaved: () => void }>) {
  const { org, admin } = useSite();
  const doc = useApi<DesignDocument>(admin ? siteApi(org, documentPath('pages', page.id)) : null);
  const [form, setForm] = useState(() => formOf(page));
  // The head code as typed; null until it is touched.
  const [head, setHead] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof PageSettingsForm>(key: K) => (value: PageSettingsForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <FormDialog title={`${txt(page, 'title')} settings`} maxWidth="md" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(pageSettingsSchema, form);
        setErrors(checked.errors);
        if (!checked.ok) return { fields: checked.errors };
        if (head !== null) await put(org, `${documentPath('pages', page.id)}/head`, { headHtml: head });
        await updateRecord(org, 'pages', page, checked.value);
        onSaved();
      }}>
      <Row>
        <Field label="Title" value={form.title} onChange={set('title')} error={errors.title} required />
        <Field label="Address" value={form.path} onChange={set('path')} error={errors.path} help="Like /about. Old links stop working when it changes." required />
      </Row>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2 }}>
        <Toggle label="Show the header" checked={form.showHeader} onChange={set('showHeader')} />
        <Toggle label="Show the footer" checked={form.showFooter} onChange={set('showFooter')} />
        <Toggle label="In the navigation" checked={form.inNavigation} onChange={set('inNavigation')} />
      </Box>

      <Typography variant="subtitle2" component="h3">Search engines</Typography>
      <SearchPreview site={site} form={form} />
      <Field label="SEO title" value={form.seoTitle} onChange={set('seoTitle')} error={errors.seoTitle} help={`${form.seoTitle.length} of 70 characters`} />
      <Field label="SEO description" value={form.metaDescription} onChange={set('metaDescription')} error={errors.metaDescription} help={`${form.metaDescription.length} of 170 characters`} multiline />
      <Row>
        <Field label="Canonical address" value={form.canonicalUrl} onChange={set('canonicalUrl')} error={errors.canonicalUrl} help="Only when the same page also lives elsewhere" />
        <Field label="Keywords" value={form.keywords} onChange={set('keywords')} error={errors.keywords} />
      </Row>
      <Toggle label="Hide this page from search engines" checked={form.noindex} onChange={set('noindex')} />

      <Typography variant="subtitle2" component="h3">Shared links</Typography>
      <Row>
        <Field label="Share title" value={form.ogTitle} onChange={set('ogTitle')} error={errors.ogTitle} />
        <Field label="Share description" value={form.ogDescription} onChange={set('ogDescription')} error={errors.ogDescription} />
      </Row>
      <ImageField label="Share image" value={form.ogImageUrl} onChange={set('ogImageUrl')} error={errors.ogImageUrl} help="1200 × 630 works best" />

      <Typography variant="subtitle2" component="h3">Care and code</Typography>
      <Row>
        <Field label="Owner" value={form.owner} onChange={set('owner')} error={errors.owner} help="Who keeps it up to date" />
        <Field label="Last reviewed" value={form.lastReviewed} onChange={set('lastReviewed')} error={errors.lastReviewed} type="date" />
      </Row>
      <Field label="Structured data (JSON-LD)" value={form.jsonLd} onChange={set('jsonLd')} error={errors.jsonLd} multiline rows={3} mono />
      {admin
        ? <Field label="Code in the head" value={head ?? doc.data?.headHtml ?? ''} onChange={setHead} error={errors.headHtml ?? doc.error?.message} disabled={!doc.data} multiline rows={3} mono help="For this page only, live as soon as you save" />
        : <Typography variant="body2" color="text.secondary">Only the organization's owners and admins can change the page's head code.</Typography>}
    </FormDialog>
  );
}
