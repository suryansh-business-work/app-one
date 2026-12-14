import { renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Issue, QualityConfig } from '../api.ts';
import { config, definition, member } from '../fixtures.ts';
import { ConfigForm, move, subState, totalState } from './ConfigForm.tsx';

vi.setConfig({ testTimeout: 30_000 });

const AUTO = ['none', 'has-phone', 'maps-reviews-min', 'custom-check'];
const THRESHOLD = ['maps-reviews-min', 'custom-check'];

function Harness({ start, issues = [], spy }: Readonly<{ start: QualityConfig; issues?: Issue[]; spy: (c: QualityConfig) => void }>) {
  const [c, setC] = useState(start);
  return <ConfigForm config={c} onChange={(next) => { spy(next); setC(next); }} readOnly={false} issues={issues} autoChecks={AUTO} thresholdChecks={THRESHOLD} />;
}
const show = (start: QualityConfig, issues: Issue[] = []) => {
  const spy = vi.fn<(c: QualityConfig) => void>();
  renderPage(<Harness start={start} issues={issues} spy={spy} />, { session: member, definition });
  return { spy, last: () => spy.mock.lastCall![0] };
};
const issue = (path: string, message: string): Issue => ({ path, code: 'x', message, amount: null });
const sub = { key: 'a', name: 'Phone', points: 30, mandatory: false, autoCheck: 'none', threshold: null, guidance: '' };

describe('ConfigForm helpers', () => {
  it('moves items, judges totals and sub-totals', () => {
    expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(totalState(Number.NaN).severity).toBe('info');
    expect(totalState(120).severity).toBe('error');
    expect(totalState(100).severity).toBe('success');
    expect(subState({ ...config.criteria[1]!, weightage: 10 }).severity).toBe('error');
    expect(subState({ ...config.criteria[1]!, weightage: 80 }).severity).toBe('warning');
  });
});

describe('ConfigForm', () => {
  it('edits a criterion: name, weightage, switches, guidance, check and threshold, and shows its issues', () => {
    const { last } = show(
      { ...config, criteria: [{ ...config.criteria[0]!, enabled: false }, config.criteria[1]!] },
      [issue('criteria', 'Too many criteria'), issue('criteria.0.threshold', 'Too big'), issue('criteria.1.subCriteria', 'Sub-criteria are wrong')],
    );
    expect(screen.getByText('Too many criteria')).toBeInTheDocument();
    expect(screen.getByText('Sub-criteria are wrong')).toBeInTheDocument();
    const first = screen.getByLabelText('Criterion Not already in the CRM');
    expect(within(first).getByText('Off')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveClass('MuiLinearProgress-colorWarning');
    fireEvent.click(within(first).getByRole('switch', { name: 'Enabled' }));
    expect(last().criteria[0]!.enabled).toBe(true);
    expect(screen.getByRole('progressbar')).toHaveClass('MuiLinearProgress-colorSuccess');
    fireEvent.click(within(first).getByRole('switch', { name: 'Mandatory (a gate)' }));
    expect(last().criteria[0]!.mandatory).toBe(false);
    fireEvent.change(within(first).getByRole('textbox', { name: 'Guidance' }), { target: { value: 'Check the CRM' } });
    expect(last().criteria[0]!.guidance).toBe('Check the CRM');
    fireEvent.change(within(first).getByRole('spinbutton', { name: 'Weightage (%)' }), { target: { value: '' } });
    expect(last().criteria[0]!.weightage).toBeNaN();
    expect(within(first).getByRole('spinbutton', { name: 'Weightage (%)' })).toHaveValue(null);
    expect(screen.getByText('Fix the weightage values to see whether they add up to 100%.')).toBeInTheDocument();

    fireEvent.mouseDown(within(first).getByRole('combobox', { name: 'Automatic check' }));
    fireEvent.click(screen.getByRole('option', { name: 'custom-check' }));
    expect(last().criteria[0]).toMatchObject({ autoCheck: 'custom-check', threshold: 1 });
    expect(within(first).getByText('Too big')).toBeInTheDocument();
    const threshold = within(first).getByRole('spinbutton', { name: 'Threshold' });
    fireEvent.change(threshold, { target: { value: '' } });
    expect(last().criteria[0]!.threshold).toBeNull();
    expect(threshold).toHaveValue(null);
    fireEvent.change(threshold, { target: { value: '25' } });
    expect(last().criteria[0]!.threshold).toBe(25);
    fireEvent.mouseDown(within(first).getByRole('combobox', { name: 'Automatic check' }));
    fireEvent.click(screen.getByRole('option', { name: 'Maps listing has at least N reviews' }));
    expect(last().criteria[0]).toMatchObject({ autoCheck: 'maps-reviews-min', threshold: 25 });
    expect(within(first).getByRole('spinbutton', { name: 'Minimum reviews' })).toHaveValue(25);
    fireEvent.mouseDown(within(first).getByRole('combobox', { name: 'Automatic check' }));
    fireEvent.click(screen.getByRole('option', { name: 'Has a phone number' }));
    expect(last().criteria[0]).toMatchObject({ autoCheck: 'has-phone', threshold: null });
  });

  it('moves criteria down and edits, moves and deletes sub-criteria', () => {
    const { last } = show({
      ...config,
      criteria: [config.criteria[0]!, { ...config.criteria[1]!, subCriteria: [sub, { ...sub, key: 'b', name: '', points: 30 }] }],
    }, [issue('criteria.0.subCriteria.1.name', 'Name it')]);
    fireEvent.click(screen.getByRole('button', { name: 'Move Not already in the CRM down' }));
    expect(last().criteria.map((c) => c.key)).toEqual(['contact', 'uniqueness']);
    const contact = screen.getByLabelText('Criterion Reachable contact');
    expect(within(contact).getByLabelText('Sub-total of Reachable contact')).toHaveTextContent('Sub-criteria points add up to the weightage.');
    const second = within(contact).getByLabelText('Sub-criterion sub-criterion 2');
    expect(within(second).getByText('Name it')).toBeInTheDocument();
    fireEvent.change(within(second).getByRole('textbox', { name: 'Sub-criterion' }), { target: { value: 'Email' } });
    expect(last().criteria[0]!.subCriteria[1]!.name).toBe('Email');
    const email = within(contact).getByLabelText('Sub-criterion Email');
    fireEvent.change(within(email).getByRole('spinbutton', { name: 'Points' }), { target: { value: '' } });
    expect(last().criteria[0]!.subCriteria[1]!.points).toBeNaN();
    expect(within(email).getByRole('spinbutton', { name: 'Points' })).toHaveValue(null);
    fireEvent.click(within(email).getByRole('switch', { name: 'Mandatory' }));
    expect(last().criteria[0]!.subCriteria[1]!.mandatory).toBe(true);
    fireEvent.change(within(email).getByRole('textbox', { name: 'Guidance' }), { target: { value: 'Any inbox' } });
    expect(last().criteria[0]!.subCriteria[1]!.guidance).toBe('Any inbox');
    fireEvent.mouseDown(within(email).getByRole('combobox', { name: 'Automatic check' }));
    fireEvent.click(screen.getByRole('option', { name: 'Has a phone number' }));
    expect(last().criteria[0]!.subCriteria[1]!.autoCheck).toBe('has-phone');
    fireEvent.click(within(contact).getByRole('button', { name: 'Move Email up' }));
    expect(last().criteria[0]!.subCriteria.map((s) => s.name)).toEqual(['Email', 'Phone']);
    fireEvent.click(within(contact).getByRole('button', { name: 'Delete Phone' }));
    expect(last().criteria[0]!.subCriteria.map((s) => s.name)).toEqual(['Email']);
  });

  it('switches qualification off gates-only and edits the minimum score and the bands', () => {
    const { last } = show({ ...config, minQualificationScore: null });
    expect(screen.queryByRole('spinbutton', { name: 'Minimum qualifying score' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Qualify on gates only' }));
    expect(last().minQualificationScore).toBe(60);
    const min = screen.getByRole('spinbutton', { name: 'Minimum qualifying score' });
    fireEvent.change(min, { target: { value: '' } });
    expect(last().minQualificationScore).toBeNaN();
    expect(min).toHaveValue(null);
    fireEvent.change(min, { target: { value: '70' } });
    expect(last().minQualificationScore).toBe(70);

    const hot = screen.getByLabelText('Band Hot');
    fireEvent.change(within(hot).getByRole('textbox', { name: 'Label' }), { target: { value: '' } });
    expect(last().bands[0]!.label).toBe('');
    const unnamed = screen.getByLabelText('Band 1');
    expect(within(unnamed).getByText('Band')).toBeInTheDocument();
    fireEvent.change(within(unnamed).getByRole('spinbutton', { name: 'Minimum score' }), { target: { value: '' } });
    expect(last().bands[0]!.min).toBeNaN();
    expect(within(unnamed).getByRole('spinbutton', { name: 'Minimum score' })).toHaveValue(null);
    fireEvent.mouseDown(within(unnamed).getByRole('combobox', { name: 'Tone' }));
    fireEvent.click(screen.getByRole('option', { name: 'Error' }));
    expect(last().bands[0]!.tone).toBe('error');
    fireEvent.click(within(unnamed).getByRole('button', { name: 'Delete band 1' }));
    expect(last().bands.map((b) => b.key)).toEqual(['warm', 'cold']);
  });
});

describe('ConfigForm total bar', () => {
  it('turns the bar red when the weightage goes over 100%', () => {
    show(config);
    fireEvent.change(screen.getAllByRole('spinbutton', { name: 'Weightage (%)' })[0]!, { target: { value: '90' } });
    expect(screen.getByRole('progressbar')).toHaveClass('MuiLinearProgress-colorError');
    expect(screen.getByText('Total weightage: 150%. Weightage cannot exceed 100%.')).toBeInTheDocument();
  });
});

describe('ConfigForm with an older stored model', () => {
  it('shows an empty minimum score when the stored model has none, and keeps a typed one', () => {
    const { last } = show({ ...config, minQualificationScore: undefined as unknown as null });
    const min = screen.getByRole('spinbutton', { name: 'Minimum qualifying score' });
    expect(min).toHaveValue(null);
    fireEvent.change(min, { target: { value: '55' } });
    expect(last().minQualificationScore).toBe(55);
  });
});
