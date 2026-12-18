/** A site's settings: its name and domains, collections, header and footer, how it looks in search and shared links. */
import { check, FormDialog } from '@dashapp/platform-ui';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { createRecord, txt, updateRecord, type Rec } from '../api.ts';
import { Choice, Field, Row, strings, Toggle, useRecords, useSite } from '../common.tsx';
import { ImageField } from '../images/Images.tsx';
import { siteSchema, SLUG, slugify, type SiteForm } from '../schemas.ts';

export const COLLECTIONS: ReadonlyArray<readonly [string, string, string]> = [
  ['blog', 'Blog', 'blogPath'], ['careers', 'Careers', 'careersPath'], ['newsletter', 'Newsletter', 'newsletterPath'],
  ['case-studies', 'Case studies', 'caseStudiesPath'], ['newsroom', 'Newsroom', 'newsroomPath'],
  ['products', 'Products', 'productsPath'],
];
const CARDS = [['summary', 'Small picture'], ['summary-large-image', 'Large picture']] as const;

const TEXTS = [
  'name', 'key', 'faviconUrl', 'seoTitle', 'seoDescription', 'ogImageUrl', 'ogTitle', 'ogDescription', 'twitterCard', 'keywords', 'jsonLd',
  'headerFragment', 'footerFragment',
] as const;

const formOf = (site: Rec | null): SiteForm => ({
  ...(Object.fromEntries(TEXTS.map((key) => [key, txt(site, key)])) as Record<(typeof TEXTS)[number], string>),
  domains: strings(site?.values.domains).join(', '),
  blockedPaths: strings(site?.values.blockedPaths).join(', '),
  active: site?.values.active !== false,
  hideFromSearch: site?.values.hideFromSearch === true,
});

export function SiteDialog({ site, onClose, onSaved }: Readonly<{ site: Rec | null; onClose: () => void; onSaved: (site: Rec) => void }>) {
  const { org } = useSite();
  const [form, setForm] = useState<SiteForm>(() => formOf(site));
  const [collections, setCollections] = useState<string[]>(() => strings(site?.values.collections));
  const [paths, setPaths] = useState<Record<string, string>>(() => Object.fromEntries(COLLECTIONS.map(([c, , key]) => [key, txt(site, key) || `/${c}`])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof SiteForm>(key: K) => (value: SiteForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <FormDialog title={site ? `${txt(site, 'name')} settings` : 'New site'} onClose={onClose} onFieldErrors={setErrors} maxWidth="md"
      onSubmit={async () => {
        const checked = check(siteSchema, form);
        setErrors(checked.errors);
        if (!checked.ok) return { fields: checked.errors };
        const pathValues = Object.fromEntries(COLLECTIONS.filter(([c]) => collections.includes(c)).map(([, , key]) => [key, paths[key].trim() || null]));
        const values = { ...checked.value, collections, ...pathValues };
        const saved = site ? await updateRecord(org, 'sites', site, values) : await createRecord(org, 'sites', values);
        onSaved(saved);
      }}>
      <Row>
        <Field label="Name" value={form.name} onChange={(v) => { set('name')(v); if (!site && (!form.key || form.key === slugify(form.name))) set('key')(slugify(v)); }} error={errors.name} required />
        <Field label="Key" value={form.key} onChange={set('key')} error={errors.key} help="Used in the site's API address" required disabled={!!site && SLUG.test(txt(site, 'key'))} />
      </Row>
      <Field label="Domains" value={form.domains} onChange={set('domains')} error={errors.domains} help="example.com, www.example.com. A domain belongs to one site." />
      <Toggle label="Site is live" checked={form.active} onChange={set('active')} />

      <Typography variant="subtitle2" component="h3">Collections</Typography>
      {COLLECTIONS.map(([c, label, key]) => (
        <Stack key={c} direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <FormControlLabel sx={{ minWidth: 170 }} label={label} control={<Checkbox checked={collections.includes(c)} onChange={(e) => setCollections((list) => (e.target.checked ? [...list, c] : list.filter((x) => x !== c)))} />} />
          {collections.includes(c) && <div style={{ flex: '1 1 180px' }}><Field label={`${label} address`} value={paths[key]} onChange={(v) => setPaths((p) => ({ ...p, [key]: v }))} error={errors[key]} /></div>}
        </Stack>
      ))}

      {site && <Chrome site={site} form={form} errors={errors} set={set} />}

      <Typography variant="subtitle2" component="h3">Search and shared links</Typography>
      <Typography variant="body2" color="text.secondary">What a page shows when it has no words or picture of its own.</Typography>
      <Row>
        <Field label="SEO title" value={form.seoTitle} onChange={set('seoTitle')} error={errors.seoTitle} />
        <Field label="SEO description" value={form.seoDescription} onChange={set('seoDescription')} error={errors.seoDescription} />
      </Row>
      <Row>
        <Field label="Share title" value={form.ogTitle} onChange={set('ogTitle')} error={errors.ogTitle} />
        <Field label="Share description" value={form.ogDescription} onChange={set('ogDescription')} error={errors.ogDescription} />
      </Row>
      <ImageField label="Share image" value={form.ogImageUrl} onChange={set('ogImageUrl')} error={errors.ogImageUrl} help="1200 × 630 works best" />
      <ImageField label="Favicon address" value={form.faviconUrl} onChange={set('faviconUrl')} error={errors.faviconUrl} />
      <Row>
        <Choice label="Card on X" value={form.twitterCard} onChange={set('twitterCard')} options={CARDS} allowEmpty="Small picture (default)" />
        <Field label="Keywords" value={form.keywords} onChange={set('keywords')} error={errors.keywords} />
      </Row>
      <Field label="Structured data (JSON-LD)" value={form.jsonLd} onChange={set('jsonLd')} error={errors.jsonLd} multiline rows={3} mono />
      <Toggle label="Hide the whole site from search engines" checked={form.hideFromSearch} onChange={set('hideFromSearch')} />
      <Field label="Paths search engines should skip" value={form.blockedPaths} onChange={set('blockedPaths')} error={errors.blockedPaths} help="/thank-you, /internal" />
    </FormDialog>
  );
}

/** The components every page of the site starts and ends with. */
function Chrome({ site, form, errors, set }: Readonly<{
  site: Rec; form: SiteForm; errors: Record<string, string>; set: (key: 'headerFragment' | 'footerFragment') => (value: string) => void;
}>) {
  const components = useRecords('fragments', { site: site.id });
  const ofKind = (kind: string) => (components.data ?? []).filter((c) => txt(c, 'kind') === kind).map((c) => [c.id, txt(c, 'name')] as const);
  const headers = ofKind('header');
  const footers = ofKind('footer');
  // Until the list is here the chosen one has no name to show.
  const shown = (id: string, options: typeof headers) => (options.some(([o]) => o === id) ? id : '');
  return (
    <>
      <Typography variant="subtitle2" component="h3">Header and footer</Typography>
      <Row>
        <Choice label="Header" value={shown(form.headerFragment, headers)} onChange={set('headerFragment')} options={headers} allowEmpty="None" error={errors.headerFragment ?? components.error?.message} help="On top of every page" />
        <Choice label="Footer" value={shown(form.footerFragment, footers)} onChange={set('footerFragment')} options={footers} allowEmpty="None" error={errors.footerFragment} help="At the end of every page" />
      </Row>
    </>
  );
}
