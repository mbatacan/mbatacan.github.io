import { describe, expect, it } from 'vitest';
import {
  formatModel,
  formatPlacement,
  formatScore,
  metricLabel,
  parseKaiRows,
  sortByPlacement,
  summarize,
  type KaiRow,
} from '../results';

const row = (overrides: Partial<KaiRow> = {}): KaiRow => ({
  competition: 'spaceship-titanic',
  label: 'loop-v2b',
  task_type: 'binary',
  metric: 'accuracy',
  model: 'CatBoostClassifier',
  cv_score: 0.8197,
  public_score: 0.80219,
  rank: 585,
  total_teams: 1575,
  top_percent: 37.1,
  placement_estimated: null,
  target_percent: 10,
  meets_target: false,
  ran_at: '2026-10-05T01:22:56.000Z',
  published_at: '2026-10-06T00:47:32.000Z',
  ...overrides,
});

describe('parseKaiRows', () => {
  it('accepts well-formed rows', () => {
    expect(parseKaiRows([row()])).toHaveLength(1);
  });

  it('throws when a column is missing', () => {
    const { model: _model, ...incomplete } = row();
    expect(() => parseKaiRows([incomplete])).toThrow();
  });

  it('throws on an unknown metric', () => {
    expect(() => parseKaiRows([{ ...row(), metric: 'bogus' }])).toThrow();
  });

  it('accepts f1 and map@3, and reads the home-data metric text as MAE', () => {
    expect(parseKaiRows([{ ...row(), metric: 'f1' }])[0].metric).toBe('f1');
    expect(parseKaiRows([{ ...row(), metric: 'mean_average_precision_@_3' }])[0].metric).toBe('mean_average_precision_@_3');
    const text = 'root_mean_squared_error_(rmse)_between_the_logarithm_of_the_predicted_value_and_the_logarithm_of_the_observed_sales_price';
    expect(parseKaiRows([{ ...row(), metric: text }])[0].metric).toBe('mae');
  });

  it('throws on an empty table', () => {
    expect(() => parseKaiRows([])).toThrow();
  });
});

describe('formatting', () => {
  it('shows MAE as a whole number and other metrics to five places', () => {
    expect(formatScore('mae', 13442.6001)).toBe('13,443');
    expect(formatScore('accuracy', 0.80219)).toBe('0.80219');
    expect(formatScore('roc_auc', 0.9427)).toBe('0.94270');
  });

  it('formats placement, marking estimated ranks', () => {
    expect(formatPlacement(row({ top_percent: 4.3, rank: 168, total_teams: 3901 }))).toBe('Top 4.3% (168 of 3,901)');
    expect(formatPlacement(row({ placement_estimated: true }))).toBe('Top 37.1% est. (585 of 1,575)');
  });

  it('shows a dash when there is no rank yet', () => {
    expect(formatPlacement(row({ rank: null, top_percent: null }))).toBe('—');
  });

  it('collapses an ensemble to a model count', () => {
    expect(formatModel('Ensemble(CatBoostRegressor,XGBRegressor,Ridge)')).toBe('Ensemble of 3');
    expect(formatModel('CatBoostClassifier')).toBe('CatBoostClassifier');
  });
});

describe('sortByPlacement and summarize', () => {
  const rows = [
    row({ competition: 'b', top_percent: 37.1 }),
    row({ competition: 'a', top_percent: 4.3, meets_target: true }),
    row({ competition: 'c', top_percent: null, rank: null }),
  ];

  it('puts the best placement first and unplaced rows last', () => {
    expect(sortByPlacement(rows).map((r) => r.competition)).toEqual(['a', 'b', 'c']);
  });

  it('counts competitions, goals met, and the best row', () => {
    const summary = summarize(rows);
    expect(summary).toMatchObject({ entered: 3, goalMet: 1, targetPercent: 10 });
    expect(summary.best?.competition).toBe('a');
  });
});

describe('metricLabel', () => {
  it('shortens map@3 and leaves other metrics as stored', () => {
    expect(metricLabel('mean_average_precision_@_3')).toBe('map@3');
    expect(metricLabel('roc_auc')).toBe('roc_auc');
  });
});
