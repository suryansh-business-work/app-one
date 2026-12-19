import { afterEach, describe, expect, it } from 'vitest';
import { definition as crm, session } from '../test/fixtures.ts';
import type { PortalDefinition, Summary } from '../types.ts';
import { appTexts, translateDefinition, translateSummary } from './definition.ts';
import { NO_TEXTS, setUiLanguage, type Texts } from './texts.ts';

const read = (texts: Partial<Texts>) => setUiLanguage({ code: 'hi', rtl: false, dateFormat: null, timeFormat: null, ...NO_TEXTS, ...texts });
const stage = crm.modules[0]!.fields[1]!;
const definition: PortalDefinition = {
  ...crm,
  modules: [{ ...crm.modules[0]!, fields: [{ ...stage, help: 'Where it stands', patternMessage: 'Not a stage' }, { key: 'city', label: 'City', type: 'text' }, crm.modules[0]!.fields[3]!] }],
  optionLists: [{ id: 'stages', name: 'Stages', description: 'Steps of a deal', options: [] }] as unknown as PortalDefinition['optionLists'],
  widgets: [
    { id: 'by-stage', title: 'By stage', description: 'Deals per stage', module: 'deals', field: 'stage' },
    { id: 'by-city', title: 'By city', description: 'Deals per city', module: 'deals', field: 'city' },
  ] as unknown as PortalDefinition['widgets'],
  sections: [{ id: 'overview', label: 'Overview', kind: 'overview' }, { id: 'deals', label: 'Deals', kind: 'module', module: 'deals', group: 'Sales' }],
};

afterEach(() => setUiLanguage(null));

describe('translateDefinition', () => {
  it('is the same definition while there is nothing to translate', () => {
    expect(translateDefinition(definition)).toBe(definition);
    read({});
    expect(translateDefinition(definition)).toBe(definition);
  });

  it('translates every name, help text and choice, and leaves ids and values alone', () => {
    read({
      texts: { CRM: 'सीआरएम', Deals: 'सौदे', Deal: 'सौदा', Stages: 'चरण', 'Steps of a deal': 'सौदे के चरण', Overview: 'सारांश', Sales: 'बिक्री', 'Where it stands': 'कहाँ है', 'Open deals': 'खुले सौदे', 'By stage': 'चरण के अनुसार' },
      places: { 'deals.stage': { New: 'नया', 'Not a stage': 'चरण नहीं' }, deals: { Stage: 'पड़ाव' } },
    });
    const got = translateDefinition(definition);
    expect(got.name).toBe('सीआरएम');
    expect(got.modules[0]).toMatchObject({ id: 'deals', name: 'सौदे', singular: 'सौदा' });
    expect(got.modules[0]!.fields[0]).toMatchObject({ key: 'stage', label: 'पड़ाव', help: 'कहाँ है', patternMessage: 'चरण नहीं', options: [{ value: 'new', label: 'नया' }, { value: 'won', label: 'Won' }] });
    expect(got.modules[0]!.fields[1]).toMatchObject({ label: 'City', help: undefined, options: undefined });
    expect(got.optionLists![0]).toMatchObject({ name: 'चरण', description: 'सौदे के चरण' });
    expect(got.kpis[0]).toMatchObject({ label: 'खुले सौदे', hint: 'Not won yet' });
    expect(got.widgets[0]!.title).toBe('चरण के अनुसार');
    expect(got.sections.map((s) => [s.label, s.group])).toEqual([['सारांश', undefined], ['सौदे', 'बिक्री']]);
    expect(translateDefinition({ ...definition, optionLists: undefined }).optionLists).toBeUndefined();
    const tours = [{ id: 'first', title: 'Deals', steps: [{ section: 'deals', title: 'Overview', text: 'Steps of a deal' }] }];
    expect(translateDefinition({ ...definition, tours }).tours).toEqual([{ id: 'first', title: 'सौदे', steps: [{ section: 'deals', title: 'सारांश', text: 'सौदे के चरण' }] }]);
  });
});

describe('translateSummary', () => {
  const chart = (id: string, labels: string[]) => ({ id, title: 'By stage', description: 'x', type: 'bar', axis: 'category', labels, series: [{ label: 'Deals', data: [1, 2] }] });
  const summary = { kpis: [{ id: 'open', label: 'Open deals', value: 2, hint: 'Not won yet' }, { id: 'gone', label: 'Gone', value: 0, hint: '' }], charts: [chart('by-stage', ['New', 'Won']), chart('by-city', ['New', 'Delhi']), chart('other', ['New'])] } as unknown as Summary;

  it('names the figures and the choices, never what people typed', () => {
    expect(translateSummary(summary, definition)).toBe(summary);
    read({ places: { deals: { 'Open deals': 'खुले', Deals: 'सौदे', 'By stage': 'चरण' }, 'deals.stage': { New: 'नया' } }, texts: { New: 'नवीन' } });
    const got = translateSummary(summary, definition);
    expect(got.kpis.map((k) => k.label)).toEqual(['खुले', 'Gone']);
    expect(got.charts.map((c) => c.labels)).toEqual([['नया', 'Won'], ['New', 'Delhi'], ['New']]);
    expect(got.charts[0]!.title).toBe('चरण');
    expect(got.charts[0]!.series[0]!.label).toBe('सौदे');
  });
});

it('names the apps of the launcher', () => {
  read({ texts: { People: 'लोग' } });
  expect(appTexts(session.apps[1]!)).toMatchObject({ id: 'hr', name: 'HR', summary: 'लोग' });
});
