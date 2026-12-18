/** What a person types for a product, and the product the server is sent. */
import type { Field, FileValue, Module } from '@dashapp/platform-ui';
import { isAmount, isCount, type Pair, type Product, type Texts } from '../api.ts';
import type { Errors } from '../common.tsx';
import { formValues, recordValues, type Values } from '../values.ts';

/** The plain fields of the form, card by card. */
export const CARDS: Array<[string, string[]]> = [
  ['Basics', ['name', 'slug', 'status', 'productType', 'category', 'brand', 'tags', 'badge', 'featured']],
  ['Photos', ['images']],
  ['Texts', ['shortDescription', 'description']],
  ['Stock and tax', ['trackStock', 'allowBackorder', 'lowStockAt', 'returnable', 'taxRate', 'taxCode']],
  ['Search engines', ['seoTitle', 'seoDescription']],
];

export type VariantForm = {
  id: string | null; options: string[]; sku: string; barcode: string; price: string; compareAtPrice: string; cost: string; weight: string; image: string; active: boolean; stock: string;
};
export type OptionForm = { name: string; values: string[] };
export type ContentForm = { highlights: string; specifications: Pair[]; questions: Pair[]; howToUse: string; care: string };
export type ProductForm = { values: Values; options: OptionForm[]; variants: VariantForm[]; content: ContentForm };

export const fieldsOf = (module: Module): Field[] => CARDS.flatMap(([, keys]) => keys.map((key) => module.fields.find((f) => f.key === key)!));
export const fieldsOfCard = (module: Module, title: string): Field[] => CARDS.find(([name]) => name === title)![1].map((key) => module.fields.find((f) => f.key === key)!);

const typed = (n: number | null) => (n === null ? '' : String(n));
export const NEW_VARIANT: VariantForm = { id: null, options: [], sku: '', barcode: '', price: '', compareAtPrice: '', cost: '', weight: '', image: '', active: true, stock: '' };

export function productForm(module: Module, product?: Product): ProductForm {
  return {
    values: formValues(fieldsOf(module), product?.record),
    options: product?.options ?? [],
    variants: product?.variants.map((v) => ({
      id: v.id, options: v.options, sku: v.sku, barcode: v.barcode, price: String(v.price), compareAtPrice: typed(v.compareAtPrice), cost: typed(v.cost), weight: typed(v.weight),
      image: v.image ?? '', active: v.active, stock: String(v.stock),
    })) ?? [NEW_VARIANT],
    content: product ? { ...product.content, highlights: product.content.highlights.join('\n') } : { highlights: '', specifications: [], questions: [], howToUse: '', care: '' },
  };
}

/** Every combination of the options, in order: `[['S','Red'], ['S','Blue'], …]`. */
const combinations = (options: OptionForm[]): string[][] =>
  options.reduce<string[][]>((all, option) => all.flatMap((row) => option.values.map((value) => [...row, value])), [[]]);

/**
 * One variant for each combination. Those that exist keep everything they have; a new one starts with the first
 * variant's prices. A product that had no options gives what it had to its first combination.
 */
export function withOptions(options: OptionForm[], variants: VariantForm[]): VariantForm[] {
  const usable = options.filter((o) => o.values.length > 0);
  const first = variants[0] ?? NEW_VARIANT;
  const single = variants.length === 1 && first.options.length !== usable.length;
  return combinations(usable).map((row, i) => {
    const known = variants.find((v) => v.options.length === row.length && v.options.every((value, at) => value === row[at]));
    if (known) return known;
    if (single && i === 0) return { ...first, options: row };
    return { ...NEW_VARIANT, options: row, price: first.price, compareAtPrice: first.compareAtPrice, cost: first.cost, weight: first.weight };
  });
}

/** The AI's texts in the form; what it left empty stays as it is. */
export function withTexts(form: ProductForm, texts: Texts): ProductForm {
  const plain = Object.entries({ shortDescription: texts.shortDescription, description: texts.description, seoTitle: texts.seoTitle, seoDescription: texts.seoDescription }).filter(([, text]) => text);
  return {
    ...form,
    values: { ...form.values, ...Object.fromEntries(plain) },
    content: {
      highlights: texts.highlights.length ? texts.highlights.join('\n') : form.content.highlights,
      specifications: texts.specifications.length ? texts.specifications : form.content.specifications,
      questions: texts.questions.length ? texts.questions : form.content.questions,
      howToUse: texts.howToUse || form.content.howToUse,
      care: texts.care || form.content.care,
    },
  };
}

export const photosIn = (form: ProductForm): FileValue[] => form.values.images as FileValue[];

/** The product as the server takes it, or what is wrong with it by field. `version`: of the product that is changed. */
export function productInput(module: Module, form: ProductForm, version?: number): { body: Record<string, unknown>; errors: Errors } {
  const { values, errors } = recordValues(fieldsOf(module), form.values);
  const optional = (text: string) => text.trim() || null;
  form.variants.forEach((v, i) => {
    const check = (key: keyof VariantForm, ok: (text: string) => boolean, message: string) => {
      const text = String(v[key]).trim();
      if ((text || key === 'price') && !ok(text)) errors[`variants.${i}.${key}`] = message;
    };
    check('price', isAmount, 'Enter a price such as 120 or 99.50.');
    check('compareAtPrice', isAmount, 'Enter a price such as 120 or 99.50.');
    check('cost', isAmount, 'Enter a price such as 120 or 99.50.');
    check('weight', isCount, 'Enter whole grams.');
    if (!v.id) check('stock', isCount, 'Enter a whole number.');
  });
  const photos = photosIn(form).map((p) => p.id);
  return {
    errors,
    body: {
      ...(version === undefined ? {} : { version }),
      values,
      options: form.options,
      variants: form.variants.map((v) => ({
        ...(v.id ? { id: v.id } : { stock: Number(v.stock) }),
        options: v.options, sku: v.sku, barcode: v.barcode, price: v.price.trim(), compareAtPrice: optional(v.compareAtPrice), cost: optional(v.cost),
        weight: v.weight.trim() ? Number(v.weight) : null, image: photos.includes(v.image) ? v.image : null, active: v.active,
      })),
      content: { ...form.content, highlights: form.content.highlights.split('\n').map((h) => h.trim()).filter(Boolean) },
    },
  };
}
