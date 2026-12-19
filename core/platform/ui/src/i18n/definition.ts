import type { ChartSpec, Field, FieldOption, Module, PortalDefinition, SessionApp, Summary } from '../types.ts';
import { t, uiLanguage } from './texts.ts';

const maybe = (text: string | undefined, place: string) => (text === undefined ? undefined : t(text, undefined, place));
const hasTexts = () => {
  const language = uiLanguage();
  return language !== null && (Object.keys(language.texts).length > 0 || Object.keys(language.places).length > 0);
};

/** A choice's name, in the wording of its field. */
export const optionText = (option: FieldOption, place: string): FieldOption => ({ ...option, label: t(option.label, undefined, place) });

function fieldTexts(field: Field, module: string): Field {
  const place = `${module}.${field.key}`;
  return {
    ...field,
    label: t(field.label, undefined, place),
    help: maybe(field.help, place),
    patternMessage: maybe(field.patternMessage, place),
    options: field.options?.map((option) => optionText(option, place)),
  };
}

const moduleTexts = (module: Module): Module => ({
  ...module,
  name: t(module.name, undefined, module.id),
  singular: t(module.singular, undefined, module.id),
  description: t(module.description, undefined, module.id),
  fields: module.fields.map((field) => fieldTexts(field, module.id)),
});

/**
 * The definition in the language of the screen: every name, label, help text and choice, by its English text and the
 * module and field it stands in. Stored values and ids stay as they are. Without translations it is the same object.
 */
export function translateDefinition(definition: PortalDefinition): PortalDefinition {
  if (!hasTexts()) return definition;
  return {
    ...definition,
    name: t(definition.name),
    description: t(definition.description),
    modules: definition.modules.map(moduleTexts),
    optionLists: definition.optionLists?.map((list) => ({ ...list, name: t(list.name), description: t(list.description) })),
    kpis: definition.kpis.map((kpi) => ({ ...kpi, label: t(kpi.label, undefined, kpi.module), hint: t(kpi.hint, undefined, kpi.module) })),
    widgets: definition.widgets.map((w) => ({ ...w, title: t(w.title, undefined, w.module), description: t(w.description, undefined, w.module) })),
    tours: definition.tours?.map((tour) => ({ ...tour, title: t(tour.title), steps: tour.steps.map((step) => ({ ...step, title: t(step.title), text: t(step.text) })) })),
    sections: definition.sections.map((section) => ({ ...section, label: t(section.label, undefined, section.module), group: section.group && t(section.group) })),
  };
}

/** Groups whose names are the definition's (a choice, yes or no); a person's name or a city stays as it was typed. */
const NAMED: ReadonlyArray<Field['type'] | undefined> = ['select', 'multiselect', 'boolean'];

function chartTexts(chart: ChartSpec, definition: PortalDefinition): ChartSpec {
  const widget = definition.widgets.find((w) => w.id === chart.id);
  const place = widget?.module ?? '';
  const field = definition.modules.find((m) => m.id === place)?.fields.find((f) => f.key === widget?.field);
  return {
    ...chart,
    title: t(chart.title, undefined, place),
    description: t(chart.description, undefined, place),
    labels: NAMED.includes(field?.type) ? chart.labels.map((label) => t(label, undefined, `${place}.${field?.key}`)) : chart.labels,
    series: chart.series.map((series) => ({ ...series, label: t(series.label, undefined, place) })),
  };
}

/** The overview's figures and charts, which the server names in English. */
export function translateSummary(summary: Summary, definition: PortalDefinition): Summary {
  if (!hasTexts()) return summary;
  return {
    kpis: summary.kpis.map((kpi) => {
      const place = definition.kpis.find((k) => k.id === kpi.id)?.module;
      return { ...kpi, label: t(kpi.label, undefined, place), hint: t(kpi.hint, undefined, place) };
    }),
    charts: summary.charts.map((chart) => chartTexts(chart, definition)),
  };
}

/** The app launcher's names, in the language of the screen. */
export const appTexts = (app: SessionApp): SessionApp => ({ ...app, name: t(app.name), summary: t(app.summary) });
