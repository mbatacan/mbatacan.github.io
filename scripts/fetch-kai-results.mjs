// Reads workspace.kai.latest_results from Databricks and writes src/data/kai-latest.json.
// Runs in CI before `astro build` (the site is static, so this is the only place credentials exist).
// Auth: DATABRICKS_TOKEN, or DATABRICKS_CLIENT_ID + DATABRICKS_CLIENT_SECRET (service principal).
// Also needs DATABRICKS_HOST and DATABRICKS_WAREHOUSE_ID. Any failure exits non-zero.

import { writeFileSync } from 'node:fs';

const OUT = new URL('../src/data/kai-latest.json', import.meta.url);

// run_id and git_sha are internal, so they are deliberately not selected.
const STATEMENT = `
  SELECT competition, label, task_type, metric, model, cv_score, public_score, rank, total_teams,
         top_percent, placement_estimated, target_percent, meets_target, ran_at, published_at
  FROM workspace.kai.latest_results
  ORDER BY competition`;

const NUMERIC = new Set(['INT', 'LONG', 'SHORT', 'BYTE', 'FLOAT', 'DOUBLE', 'DECIMAL']);

function env(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing env var ${name}`);
  return value;
}

async function request(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${url} -> ${res.status} ${await res.text()}`);
  return res.json();
}

async function accessToken(host) {
  if (process.env.DATABRICKS_TOKEN) return process.env.DATABRICKS_TOKEN;
  const id = env('DATABRICKS_CLIENT_ID');
  const secret = env('DATABRICKS_CLIENT_SECRET');
  const body = await request(`${host}/oidc/v1/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials&scope=all-apis',
  });
  return body.access_token;
}

/** The Statement API returns every value as a string; restore types from the result manifest. */
function typed(value, type) {
  if (value === null) return null;
  if (NUMERIC.has(type)) return Number(value);
  if (type === 'BOOLEAN') return value === 'true';
  return value;
}

const host = env('DATABRICKS_HOST').replace(/\/$/, '');
const token = await accessToken(host);
const result = await request(`${host}/api/2.0/sql/statements`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    warehouse_id: env('DATABRICKS_WAREHOUSE_ID'),
    statement: STATEMENT,
    wait_timeout: '50s',
    on_wait_timeout: 'CANCEL',
    format: 'JSON_ARRAY',
    disposition: 'INLINE',
  }),
});

if (result.status.state !== 'SUCCEEDED') {
  throw new Error(`Statement ${result.status.state}: ${JSON.stringify(result.status.error ?? {})}`);
}

const columns = result.manifest.schema.columns;
const rows = (result.result?.data_array ?? []).map((row) =>
  Object.fromEntries(columns.map((c, i) => [c.name, typed(row[i], c.type_name)])),
);
if (rows.length === 0) throw new Error('workspace.kai.latest_results returned no rows');

writeFileSync(OUT, `${JSON.stringify(rows, null, 2)}\n`);
console.log(`Wrote ${rows.length} rows to src/data/kai-latest.json`);
