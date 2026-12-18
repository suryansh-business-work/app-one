/** The product form: texts, photos, options and their variants, stock rules, tax and search engine texts. */
import { ApiError, Card, errorMessage, FieldInput, listQuery, moduleApi, moneyLabel, notifySuccess, RepeatingRows, request, SectionHeader, useApi, usePortal, withQuery, type Field as FieldDef, type Module, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
import AutoAwesome from '@mui/icons-material/AutoAwesome';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { text, type Pair, type Product, type Texts } from '../api.ts';
import { AskDialog, Choice, Field, Loaded, Row, Toggle, useShop, type Errors } from '../common.tsx';
import { PARCEL } from './ManyProducts.tsx';
import { choicesOf, fieldsOfCard, photosIn, productForm, productInput, withOptions, withTexts, type OptionForm, type ProductForm, type VariantForm } from './productForm.ts';

const WIDE = ['images', 'description', 'shortDescription', 'seoDescription'];
const VALUES: FieldDef = { key: 'values', label: 'Values', type: 'tags', required: true, help: 'Type one and press Enter, such as S, M, L.' };

function Variant({ variant, photos, name, errors, onChange }: Readonly<{
  variant: VariantForm; photos: Array<{ value: string; label: string }>; name: string; errors: (key: string) => string | undefined; onChange: (next: VariantForm) => void;
}>) {
  const part = (key: 'sku' | 'barcode' | 'price' | 'compareAtPrice' | 'cost' | 'stock' | (typeof PARCEL)[number][0]) => ({ value: variant[key], onChange: (value: string) => onChange({ ...variant, [key]: value }), error: errors(key) });
  return (
    <Paper variant="outlined" role="group" aria-label={name} sx={{ p: 1.25 }}>
      <Stack direction="row" sx={{ alignItems: 'center', mb: 1 }}>
        <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>{name}</Typography>
        <Toggle label="On sale" value={variant.active} onChange={(active) => onChange({ ...variant, active })} />
      </Stack>
      <Row columns={4}>
        <Field label={moneyLabel('Price ({currency})')} required {...part('price')} />
        <Field label={moneyLabel('Old price ({currency})')} {...part('compareAtPrice')} help="Shown crossed out." />
        <Field label={moneyLabel('Cost ({currency})')} {...part('cost')} help="What the shop pays." />
        <Field label="SKU" {...part('sku')} help="Left empty, one is made." />
        <Field label="Barcode" {...part('barcode')} />
        <Field label="In stock" {...part('stock')} disabled={!!variant.id} help={variant.id ? 'Change it under Stock.' : undefined} />
        {photos.length > 0 && <Choice label="Photo" value={photos.some((p) => p.value === variant.image) ? variant.image : ''} onChange={(image) => onChange({ ...variant, image })} options={photos} empty="The first one" />}
        {PARCEL.map(([key, label]) => <Field key={key} label={label} {...part(key)} />)}
      </Row>
    </Paper>
  );
}

function Pairs({ label, prefix, rows, onChange, names, error }: Readonly<{ label: string; prefix: string; rows: Pair[]; onChange: (rows: Pair[]) => void; names: [string, string]; error?: string }>) {
  return (
    <RepeatingRows label={label} prefix={prefix} rows={rows} onChange={onChange} newRow={() => ({ name: '', value: '' })} max={40} error={error} reorderable addLabel={`Add a ${label.toLowerCase()}`}
      renderRow={(row, { set }) => <Row><Field label={names[0]} value={row.name} onChange={(v) => set('name', v)} /><Field label={names[1]} value={row.value} onChange={(v) => set('value', v)} multiline /></Row>} />
  );
}

/** What the product has of the shop's filters, so shoppers find it when they narrow a list. */
function Filters({ filters, value, onChange, error }: Readonly<{ filters: PortalRecord[]; value: ProductForm['facets']; onChange: (next: ProductForm['facets']) => void; error?: string }>) {
  return (
    <Card title="Filters">
      <Row>
        {filters.map((f) => (
          <FieldInput key={f.id} value={value[f.id] ?? []} onChange={(next) => onChange({ ...value, [f.id]: next as string[] })}
            field={{ key: f.id, label: text(f, 'name'), type: 'multiselect', options: choicesOf(f).map((c) => ({ value: c, label: c })) }} />
        ))}
      </Row>
      {error && <Typography variant="caption" color="error" role="alert">{error}</Typography>}
    </Card>
  );
}

/** Asks what the AI should know, and puts what it writes into the form. Nothing is saved until the person saves. */
function Writer({ id, onTexts, onClose }: Readonly<{ id: string; onTexts: (texts: Texts) => void; onClose: () => void }>) {
  const { api } = useShop();
  return (
    <AskDialog title="Write with AI" submitLabel="Write" onClose={onClose}
      description="The AI writes the texts from what the product says now and what you add here. Check them before you save."
      asks={[{ key: 'notes', label: 'What should it know?', kind: 'long', help: 'Material, who it is for, the tone you want.' }]}
      onSubmit={async (values) => {
        onTexts(await request<Texts>(`${api}/products/${id}/describe`, { method: 'POST', body: values }));
        notifySuccess('The texts are in the form. Check them, then save.');
      }} />
  );
}

type EditorProps = Readonly<{ module: Module; product?: Product; onSaved: (id: string) => void; onCancel: () => void }>;

export function ProductEditor({ module, product, onSaved, onCancel }: EditorProps) {
  const { api, org } = useShop();
  const filters = useApi<RecordPage>(withQuery(moduleApi(org, 'filters'), listQuery({ pageSize: 100, sort: { field: 'position', dir: 'asc' } }))).data?.items;
  const record = product?.record;
  const [form, setForm] = useState<ProductForm>(() => productForm(module, product));
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  const set = (change: Partial<ProductForm>) => setForm((now) => ({ ...now, ...change }));
  const setContent = (change: Partial<ProductForm['content']>) => set({ content: { ...form.content, ...change } });
  const setOptions = (options: OptionForm[]) => set({ options, variants: withOptions(options, form.variants) });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const checked = productInput(module, form, record?.version, filters);
    setErrors(checked.errors);
    if (Object.keys(checked.errors).length) return setProblem('Some fields need another look.');
    setProblem(null);
    setBusy(true);
    try {
      const saved = await request<Product>(`${api}/products${record ? `/${record.id}` : ''}`, { method: record ? 'PUT' : 'POST', body: checked.body });
      notifySuccess(record ? 'The product was saved.' : 'The product was added.');
      return onSaved(saved.record.id);
    } catch (error) {
      setBusy(false);
      if (error instanceof ApiError) setErrors(error.fields);
      return setProblem(errorMessage(error));
    }
  };

  const plain = (title: string) => (
    <Row>
      {fieldsOfCard(module, title).map((f) => (
        <Box key={f.key} sx={{ gridColumn: WIDE.includes(f.key) ? '1 / -1' : undefined }}>
          <FieldInput field={f} module={module.id} value={form.values[f.key]!} error={errors[f.key]} link={record?.refs?.[f.key]}
            onChange={(value) => set({ values: { ...form.values, [f.key]: value } })} />
        </Box>
      ))}
    </Row>
  );
  const photos = photosIn(form).map((p) => ({ value: p.id, label: p.name }));
  const others = Object.entries(errors).filter(([key]) => key === 'variants' || key === 'options');

  // The dialog stands beside the form, not in it: its own submit must not save the product.
  return (
    <>
    <form onSubmit={(event) => void submit(event)} noValidate>
      <Stack spacing={1.5}>
        <SectionHeader title={record ? `Edit ${text(record, 'name')}` : 'New product'} description="What it is, what it costs and how it is sold."
          actions={record && <Button color="inherit" variant="outlined" startIcon={<AutoAwesome />} onClick={() => setWriting(true)}>Write with AI</Button>} />
        <Card title="Basics">{plain('Basics')}</Card>
        <Card title="Photos">{plain('Photos')}</Card>
        <Card title="Options">
          <Stack spacing={1}>
            <Typography variant="body2" color="text.secondary">For a product that comes in sizes, colours or other kinds. Every combination becomes a variant below.</Typography>
            <RepeatingRows label="Option" prefix="options" rows={form.options} onChange={setOptions} newRow={() => ({ name: '', values: [] })} max={3} errors={errors} addLabel="Add an option"
              renderRow={(row, { set: setRow, errors: own }) => (
                <Row>
                  <Field label="Name" value={row.name} onChange={(v) => setRow('name', v)} error={own.name} help="Such as Size or Colour." />
                  <FieldInput field={VALUES} value={row.values} onChange={(v) => setRow('values', v as string[])} error={own.values} />
                </Row>
              )} />
          </Stack>
        </Card>
        <Card title={form.options.length ? `Variants (${form.variants.length})` : 'Price and stock'}>
          <Stack spacing={1}>
            {others.map(([key, message]) => <Alert key={key} severity="error">{message}</Alert>)}
            {form.variants.map((v, i) => (
              <Variant key={v.options.join('\n')} variant={v} name={v.options.join(' / ') || 'This product'} photos={photos} errors={(key) => errors[`variants.${i}.${key}`]}
                onChange={(next) => set({ variants: form.variants.map((x, at) => (at === i ? next : x)) })} />
            ))}
          </Stack>
        </Card>
        {!!filters?.length && <Filters filters={filters} value={form.facets} onChange={(facets) => set({ facets })} error={errors.facets} />}
        <Card title="Stock and tax">{plain('Stock and tax')}</Card>
        <Card title="Texts">
          <Stack spacing={1.5}>
            {plain('Texts')}
            <Field label="Highlights" value={form.content.highlights} onChange={(highlights) => setContent({ highlights })} error={errors.highlights} help="One short point per line." multiline />
            <Field label="How to use it" value={form.content.howToUse} onChange={(howToUse) => setContent({ howToUse })} error={errors.howToUse} multiline />
            <Field label="Care" value={form.content.care} onChange={(care) => setContent({ care })} error={errors.care} multiline />
            <Typography variant="subtitle2">Facts</Typography>
            <Pairs label="Fact" prefix="specifications" names={['Name', 'Value']} rows={form.content.specifications} onChange={(specifications) => setContent({ specifications })} error={errors.specifications} />
            <Typography variant="subtitle2">Questions and answers</Typography>
            <Pairs label="Question" prefix="questions" names={['Question', 'Answer']} rows={form.content.questions} onChange={(questions) => setContent({ questions })} error={errors.questions} />
          </Stack>
        </Card>
        <Card title="Search engines">{plain('Search engines')}</Card>
        {problem && <Alert severity="error">{problem}</Alert>}
        <Stack direction="row" spacing={1}>
          <Button type="submit" variant="contained" color="inherit" disabled={busy}>{record ? 'Save the product' : 'Add the product'}</Button>
          <Button color="inherit" onClick={onCancel} disabled={busy}>Cancel</Button>
        </Stack>
      </Stack>
    </form>
    {writing && <Writer id={record!.id} onTexts={(texts) => setForm((now) => withTexts(now, texts))} onClose={() => setWriting(false)} />}
    </>
  );
}

/** The form of a product that exists, once it is loaded. */
export function EditProduct({ id, onSaved, onCancel }: Readonly<{ id: string; onSaved: (id: string) => void; onCancel: () => void }>) {
  const { api } = useShop();
  const module = usePortal().definition.modules.find((m) => m.id === 'products')!;
  const state = useApi<Product>(`${api}/products/${encodeURIComponent(id)}`);
  return <Loaded state={state}>{(product) => <ProductEditor module={module} product={product} onSaved={onSaved} onCancel={onCancel} />}</Loaded>;
}
