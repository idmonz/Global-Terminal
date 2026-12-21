// Pure display-only helper. Never fills missing observations or changes engine inputs.
export type SparkPoint = { t: number; c: number | null };
export function sparkWindow(rows: SparkPoint[], step: number, width: number, height: number, reverse = false) {
  if (!Number.isFinite(step) || step <= 0 || !Number.isFinite(width) || width < 4 ||
      !Number.isFinite(height) || height < 4 || rows.some((r,i) => !Number.isFinite(r.t) || (i > 0 && r.t <= rows[i - 1].t)))
    return { path: "", count: 0, min: null, max: null, missing: rows.length };
  const valid = rows.filter((r) => Number.isFinite(r.t) && r.c !== null && Number.isFinite(r.c));
  const count = valid.length;
  if (!count) return { path: "", count, min: null, max: null, missing: rows.length };
  const min = Math.min(...valid.map((r) => r.c!)), max = Math.max(...valid.map((r) => r.c!));
  const first = rows[0].t, last = rows.at(-1)!.t;
  const duration = Math.max(step, last - first);
  let path = "", prev: number | null = null;
  for (const row of rows) {
    if (row.c === null || !Number.isFinite(row.c) || !Number.isFinite(row.t)) {
      prev = null;
      continue;
    }
    const ratio = max === min ? 0.5 : (row.c - min) / (max - min);
    const x = 2 + (width - 4) * (row.t - first) / duration;
    const y = 2 + (height - 4) * (reverse ? ratio : 1 - ratio);
    path += (prev !== null && row.t - prev === step ? "L" : "M") + x.toFixed(2) + " " + y.toFixed(2);
    prev = row.t;
  }
  return { path, count, min, max, missing: Math.max(rows.length, Math.round((last - first) / step) + 1) - count };
}
