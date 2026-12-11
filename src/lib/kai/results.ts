import { z } from 'zod';

const METRICS = ['accuracy', 'balanced_accuracy', 'roc_auc', 'f1', 'mean_average_precision_@_3', 'rmse', 'mse', 'rmsle', 'mae'] as const;
export type Metric = (typeof METRICS)[number];

const LOWER_IS_BETTER: ReadonlySet<Metric> = new Set(['rmse', 'mse', 'rmsle', 'mae']);

/** KAI's table stores the home-data competition's metric as Kaggle's description text, but its
 * scores are MAE (13,442 vs 0.12 for an RMSLE). Rewritten here until KAI stores the right metric;
 * every other unknown metric still fails the parse.
 */
const HOME_DATA_METRIC_TEXT =
  'root_mean_squared_error_(rmse)_between_the_logarithm_of_the_predicted_value_and_the_logarithm_of_the_observed_sales_price';
const fixMetric = (metric: unknown) => (metric === HOME_DATA_METRIC_TEXT ? 'mae' : metric);

/** One row of workspace.kai.latest_results (the columns scripts/fetch-kai-results.mjs selects). */
const KaiRowSchema = z.object({
  competition: z.string(),
  label: z.string(),
  task_type: z.enum(['binary', 'multiclass', 'regression']),
  metric: z.preprocess(fixMetric, z.enum(METRICS)),
  model: z.string(),
  cv_score: z.number(),
  public_score: z.number().nullable(),
  rank: z.number().nullable(),
  total_teams: z.number().nullable(),
  top_percent: z.number().nullable(),
  placement_estimated: z.boolean().nullable(),
  target_percent: z.number(),
  meets_target: z.boolean(),
  ran_at: z.string(),
  published_at: z.string(),
});

export type KaiRow = z.infer<typeof KaiRowSchema>;

/** Validate the fetched table; throws (failing the build) if a column is missing or mistyped. */
export function parseKaiRows(raw: unknown): KaiRow[] {
  return z.array(KaiRowSchema).min(1).parse(raw);
}

/** Display titles; Kai stores only the Kaggle slug. An unmapped slug is shown as-is. */
const TITLES: Record<string, string> = {
  'spaceship-titanic': 'Spaceship Titanic',
  'house-prices-advanced-regression-techniques': 'House Prices',
  'home-data-for-ml-course': 'Home Data for ML Course',
  'nlp-getting-started': 'NLP Getting Started',
  'playground-series-s5e5': 'Playground S5E5',
  'playground-series-s5e6': 'Playground S5E6',
  'playground-series-s5e7': 'Playground S5E7',
  'playground-series-s5e10': 'Playground S5E10',
  'playground-series-s6e1': 'Playground S6E1',
  'playground-series-s6e3': 'Playground S6E3',
  'playground-series-s6e4': 'Playground S6E4',
  'playground-series-s6e5': 'Playground S6E5',
  'playground-series-s6e7': 'Playground S6E7',
  'playground-series-s6e8': 'Playground S6E8',
  'playground-series-s6e9': 'Playground S6E9',
  'playground-series-s6e10': 'Playground S6E10',
};

export const competitionTitle = (slug: string): string => TITLES[slug] ?? slug;

/** Metric names as shown on the page. */
export const metricLabel = (metric: Metric): string =>
  metric === 'mean_average_precision_@_3' ? 'map@3' : metric;

export const isLowerBetter = (metric: Metric): boolean => LOWER_IS_BETTER.has(metric);

/** MAE is a whole number; every other metric gets five places. */
export function formatScore(metric: Metric, value: number): string {
  return metric === 'mae'
    ? Math.round(value).toLocaleString('en-US')
    : value.toFixed(5);
}

/** "Top 4.3% (168 of 3,901)", with "est." when Kai isn't on the board; a dash while unscored. */
export function formatPlacement(row: KaiRow): string {
  if (row.top_percent === null || row.rank === null || row.total_teams === null) return '—';
  const est = row.placement_estimated ? ' est.' : '';
  return `Top ${row.top_percent.toFixed(1)}%${est} (${row.rank.toLocaleString('en-US')} of ${row.total_teams.toLocaleString('en-US')})`;
}

/** "Ensemble(A,B,C)" -> "Ensemble of 3"; anything else unchanged. */
export function formatModel(model: string): string {
  const match = /^Ensemble\((.*)\)$/.exec(model);
  return match ? `Ensemble of ${match[1].split(',').length}` : model;
}

/** Best placement first; rows with no placement last. */
export function sortByPlacement(rows: KaiRow[]): KaiRow[] {
  const key = (r: KaiRow) => r.top_percent ?? Number.POSITIVE_INFINITY;
  return [...rows].sort((a, b) => key(a) - key(b));
}

export interface KaiSummary {
  entered: number;
  goalMet: number;
  /** Placement goal, e.g. 10 for top 10%; null when rows disagree. */
  targetPercent: number | null;
  best: KaiRow | null;
  updated: string;
}

export function summarize(rows: KaiRow[]): KaiSummary {
  const targets = new Set(rows.map((r) => r.target_percent));
  return {
    entered: rows.length,
    goalMet: rows.filter((r) => r.meets_target).length,
    targetPercent: targets.size === 1 ? rows[0].target_percent : null,
    best: sortByPlacement(rows).find((r) => r.top_percent !== null) ?? null,
    updated: rows.map((r) => r.published_at).sort().at(-1)!, // non-empty: parseKaiRows requires a row
  };
}
