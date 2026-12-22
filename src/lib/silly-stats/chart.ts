import type { Series } from './schema';

// Narrow canvas so text stays readable when the SVG scales down to a phone.
export const W = 420;
export const H = 318;
export const PAD = { left: 50, right: 50, top: 14, bottom: 48 };

export interface Scale {
  ticks: { value: number; y: number }[];
  path: string;
  dots: { cx: number; cy: number; year: number; value: number }[];
}

/** Round tick spacing to 1, 2 or 5 times a power of ten. */
function niceStep(range: number, count: number): number {
  const raw = range / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
}

/** Year axis shared by both series: pixel mapping and tick years. */
export function yearAxis(a: Series, b: Series): { px: (year: number) => number; ticks: number[] } {
  const years = [...a.points, ...b.points].map((p) => p[0]);
  const min = Math.min(...years);
  const max = Math.max(...years);
  const px = (year: number) => PAD.left + ((year - min) / (max - min)) * (W - PAD.left - PAD.right);
  const step = max - min > 20 ? 5 : max - min > 10 ? 2 : 1;
  const ticks: number[] = [];
  for (let y = Math.ceil(min / step) * step; y <= max; y += step) ticks.push(y);
  return { px, ticks };
}

/** Line, dots and y ticks for one series on its own y scale. */
export function buildScale(series: Series, px: (year: number) => number): Scale {
  const values = series.points.map((p) => p[1]);
  const step = niceStep(Math.max(...values) - Math.min(...values) || 1, 4);
  const lo = Math.floor(Math.min(...values) / step) * step;
  const hi = Math.ceil(Math.max(...values) / step) * step;
  const py = (v: number) => H - PAD.bottom - ((v - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push({ value: Number(v.toPrecision(12)), y: py(v) });
  const dots = series.points.map(([year, value]) => ({ cx: px(year), cy: py(value), year, value }));
  const path = dots.map((d, i) => `${i ? 'L' : 'M'}${d.cx.toFixed(1)},${d.cy.toFixed(1)}`).join('');
  return { ticks, path, dots };
}

/** Compact tick label: 12500 becomes "12.5k". */
export function formatTick(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e6) return `${+(v / 1e6).toPrecision(3)}M`;
  if (abs >= 1e4) return `${+(v / 1e3).toPrecision(3)}k`;
  return `${+v.toPrecision(4)}`;
}
