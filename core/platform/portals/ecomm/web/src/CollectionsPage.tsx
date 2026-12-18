/** The Collections section: the list at `/o/:org/collections`, a new one at `…/new` and one with its products at `…/:id`. */
import { ApiError, Card, Empty, errorMessage, FieldInput, formatMoney, ModuleDataTable, notifySuccess, request, SectionHeader, useApi, useConfirm, useDebounced, usePortal, type Module } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { text, type Collection, type CollectionProduct, type Found, type Level } from './api.ts';
import { act, ChoiceChip, Loaded, Missing, Photo, Row, useSection, useShop, VariantPicker, type Errors } from './common.tsx';
import { formValues, recordValues, type Values } from './values.ts';

const RULES = ['category', 'brand', 'productType', 'tags', 'priceFrom', 'priceTo', 'minOff', 'onlyFeatured', 'onlyInStock'];
const BASICS = ['name', 'slug', 'description', 'image'];
const SHOWN = ['active', 'showOnHome', 'from', 'until', 'position'];
const SEARCH = ['seoTitle', 'seoDescription'];
const WIDE = ['description', 'image', 'seoDescription', 'tags'];

const useModule = () => usePortal().definition.modules.find((m) => m.id === 'collections')!;
const fieldsOf = (module: Module, keys: readonly string[]) => keys.map((key) => module.fields.find((f) => f.key === key)!);

function ProductRow({ product, children }: Readonly<{ product: CollectionProduct; children?: ReactNode }>) {
  return (
    <Stack component="li" direction="row" spacing={1} sx={{ alignItems: 'center', py: 0.5 }}>
      <Photo id={product.image} size={32} />
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{product.name}</Typography>
        <Typography variant="caption" color="text.secondary">{formatMoney(product.price)}</Typography>
      </Box>
      {product.status !== 'active' && <ChoiceChip module="products" field="status" value={product.status} />}
      {children}
    </Stack>
  );
}

const LIST = { listStyle: 'none', m: 0, p: 0 };

/** Products picked by hand, in the order shoppers see them. */
function Chosen({ products, onChange, error }: Readonly<{ products: CollectionProduct[]; onChange: (next: CollectionProduct[]) => void; error?: string }>) {
  const add = ({ product, name, image, price, status }: Level) => {
    if (!products.some((p) => p.id === product)) onChange([...products, { id: product, name, image, price, status }]);
  };
  const move = (from: number, to: number) => onChange(products.toSpliced(from, 1).toSpliced(to, 0, products[from]!));
  return (
    <Card title={`Products (${products.length})`}>
      <Stack spacing={1}>
        <VariantPicker label="Add a product" onPick={add} />
        {error && <Typography variant="caption" color="error" role="alert">{error}</Typography>}
        {products.length === 0 && <Empty>Nothing chosen yet.</Empty>}
        <Stack component="ol" sx={LIST}>
          {products.map((p, i) => (
            <ProductRow key={p.id} product={p}>
              <IconButton aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUpward fontSize="small" /></IconButton>
              <IconButton aria-label={`Move ${p.name} down`} disabled={i === products.length - 1} onClick={() => move(i, i + 1)}><ArrowDownward fontSize="small" /></IconButton>
              <IconButton aria-label={`Take out ${p.name}`} onClick={() => onChange(products.filter((x) => x !== p))}><DeleteOutline fontSize="small" /></IconButton>
            </ProductRow>
          ))}
        </Stack>
        <Typography variant="caption" color="text.secondary">Shoppers see only those on sale.</Typography>
      </Stack>
    </Card>
  );
}

/** What the rules find now, half a second after the last change. */
function Matches({ values }: Readonly<{ values: Record<string, unknown> }>) {
  const { api } = useShop();
  const body = useDebounced(JSON.stringify({ values }), 400);
  const [found, setFound] = useState<Found | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    request<Found>(`${api}/collections/preview`, { method: 'POST', body: JSON.parse(body), signal: stop.signal })
      .then((next) => {
        setFound(next);
        setProblem(null);
      })
      .catch((error: unknown) => {
        if (!stop.signal.aborted) setProblem(errorMessage(error));
      });
    return () => stop.abort();
  }, [api, body]);
  return (
    <Card title="Products it finds now">
      {problem && <Alert severity="warning">{problem}</Alert>}
      {found && !problem && (found.total === 0
        ? <Empty>No product on sale fits these rules.</Empty>
        : (
          <>
            <Stack component="ul" sx={LIST}>{found.products.map((p) => <ProductRow key={p.id} product={p} />)}</Stack>
            <Typography variant="caption" color="text.secondary">{found.total > found.products.length ? `The first ${found.products.length} of ${found.total}.` : `${found.total} in all.`}</Typography>
          </>
        ))}
    </Card>
  );
}

function Editor({ collection, onSaved, onClose }: Readonly<{ collection?: Collection; onSaved: (id: string) => void; onClose: () => void }>) {
  const { api, org } = useShop();
  const confirm = useConfirm();
  const module = useModule();
  const record = collection?.record;
  const [version, setVersion] = useState(record?.version);
  const [form, setForm] = useState<Values>(() => formValues(module.fields, record));
  const [products, setProducts] = useState(record?.values.kind === 'chosen' ? collection!.products : []);
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const byRules = form.kind === 'rules';
  const url = `${api}/collections${record ? `/${record.id}` : ''}`;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const checked = recordValues(module.fields, form);
    setErrors(checked.errors);
    if (Object.keys(checked.errors).length) return setProblem('Some fields need another look.');
    setProblem(null);
    setBusy(true);
    try {
      const body = { version, values: checked.values, ...(byRules ? {} : { products: products.map((p) => p.id) }) };
      const saved = await request<Collection>(url, { method: record ? 'PUT' : 'POST', body });
      setVersion(saved.record.version);
      notifySuccess('The collection was saved.');
      onSaved(saved.record.id);
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setProblem(errorMessage(error));
    }
    return setBusy(false);
  };
  const remove = async () => {
    if (!await confirm({ title: `Delete ${text(record!, 'name')}?`, message: 'Its page leaves the shop. The products stay.', confirmLabel: 'Delete', destructive: true })) return;
    if (await act(() => request(url, { method: 'DELETE' }), 'The collection was deleted.')) onClose();
  };

  const part = (keys: readonly string[]) => (
    <Row>
      {fieldsOf(module, keys).map((f) => (
        <Box key={f.key} sx={{ gridColumn: WIDE.includes(f.key) ? '1 / -1' : undefined }}>
          <FieldInput field={f} module={module.id} value={form[f.key]!} error={errors[f.key]} link={record?.refs?.[f.key]} onChange={(value) => setForm((now) => ({ ...now, [f.key]: value }))} />
        </Box>
      ))}
    </Row>
  );
  const ruleValues = recordValues(fieldsOf(module, [...RULES, 'kind']), form).values;

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <Stack spacing={1.5}>
        <SectionHeader title={record ? text(record, 'name') : 'New collection'} description="A page of the shop with products you choose, or with all that fit your rules."
          actions={record && <>
            <Button component={Link} href={`/p/${org}/shop?collection=${encodeURIComponent(text(record, 'slug'))}`} target="_blank" rel="noopener" color="inherit" variant="outlined">See it in the shop</Button>
            <Button color="error" variant="outlined" onClick={() => void remove()}>Delete</Button>
          </>} />
        <Card title="Basics">{part(BASICS)}</Card>
        <Card title="What is in it">
          <Stack spacing={1.5}>
            {part(['kind'])}
            {byRules && <Typography variant="body2" color="text.secondary">A product is in it when everything you fill in fits.</Typography>}
            {byRules && part(RULES)}
          </Stack>
        </Card>
        {byRules ? <Matches values={ruleValues} /> : <Chosen products={products} onChange={setProducts} error={errors.products} />}
        <Card title="Where and when it shows">{part(SHOWN)}</Card>
        <Card title="Search engines">{part(SEARCH)}</Card>
        {problem && <Alert severity="error">{problem}</Alert>}
        <Stack direction="row" spacing={1}>
          <Button type="submit" variant="contained" color="inherit" disabled={busy}>Save the collection</Button>
          <Button color="inherit" onClick={onClose} disabled={busy}>Back to the list</Button>
        </Stack>
      </Stack>
    </form>
  );
}

function Existing({ id, onSaved, onClose }: Readonly<{ id: string; onSaved: (id: string) => void; onClose: () => void }>) {
  const { api } = useShop();
  const state = useApi<Collection>(`${api}/collections/${encodeURIComponent(id)}`);
  return <Loaded state={state}>{(collection) => <Editor collection={collection} onSaved={onSaved} onClose={onClose} />}</Loaded>;
}

export function CollectionsPage({ title }: Readonly<{ title: string }>) {
  const module = useModule();
  const { parts, go } = useSection('collections');
  const [id, ...more] = parts;
  const back = () => go('');
  const open = (to: string) => go(`/${to}`, true);
  if (more.length) return <Missing onBack={back} />;
  if (id === 'new') return <Editor onSaved={open} onClose={back} />;
  if (id) return <Existing key={id} id={id} onSaved={open} onClose={back} />;
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description={module.description} actions={<Button variant="contained" color="inherit" startIcon={<Add />} onClick={() => go('/new')}>New collection</Button>} />
      <ModuleDataTable module={module} tableId="ecomm-collections" onRowClick={(r) => go(`/${r.id}`)} searchPlaceholder="Search collections" emptyText="No collections yet." />
    </Stack>
  );
}
