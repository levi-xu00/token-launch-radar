// Token radar, statistics primitives for model radar-3.
//
// Everything here is deterministic: the only randomness is a mulberry32 PRNG
// with a fixed seed, so two runs of the program on the same snapshot produce
// byte-identical output (the pipeline property radar-2 established and
// radar-3 keeps). No library code: the entry's sessions must show every line
// the scorer counts, and a regression is a page of arithmetic, not a package.

/** A deterministic PRNG (mulberry32): same seed, same stream, on any machine. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates shuffle of a copy, driven by the given stream. */
export function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/**
 * A stratified train/test split: within each stratum, a seeded shuffle sends
 * `frac` of the rows (at least one, when the stratum has more than one row)
 * to the test side. Strata are visited in sorted key order so the split does
 * not depend on row order.
 */
export function stratifiedSplit(strata: readonly string[], frac: number, seed: number): { train: number[]; test: number[] } {
  const rand = mulberry32(seed);
  const byStratum = new Map<string, number[]>();
  strata.forEach((s, i) => {
    const list = byStratum.get(s);
    if (list === undefined) byStratum.set(s, [i]);
    else list.push(i);
  });
  const train: number[] = [];
  const test: number[] = [];
  for (const key of [...byStratum.keys()].sort()) {
    const rows = shuffled(byStratum.get(key)!, rand);
    const k = rows.length > 1 ? Math.max(1, Math.round(rows.length * frac)) : 0;
    test.push(...rows.slice(0, k));
    train.push(...rows.slice(k));
  }
  train.sort((a, b) => a - b);
  test.sort((a, b) => a - b);
  return { train, test };
}

/** The median of a non-empty list. */
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]) / 2;
}

/** The q-quantile of a non-empty list (linear interpolation, numpy's default). */
export function quantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0]!;
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Ordinary least squares for y ~ intercept + slope * x. */
export function ols(x: readonly number[], y: readonly number[]): { intercept: number; slope: number } {
  const n = x.length;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i]! - mx) * (y[i]! - my);
    sxx += (x[i]! - mx) * (x[i]! - mx);
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  return { intercept: my - slope * mx, slope };
}

/**
 * Huber robust regression for y ~ intercept + slope * x, by iteratively
 * reweighted least squares: the scale is 1.4826 * MAD of the residuals and
 * the Huber delta is 1.345 * scale, the textbook pairing. Starts from OLS
 * and iterates to a fixed point (at most 100 rounds).
 */
export function huber(x: readonly number[], y: readonly number[]): { intercept: number; slope: number } {
  let { intercept, slope } = ols(x, y);
  const n = x.length;
  for (let iter = 0; iter < 100; iter++) {
    const resid = y.map((v, i) => v - (intercept + slope * x[i]!));
    const med = median(resid);
    const mad = median(resid.map((r) => Math.abs(r - med)));
    const sigma = Math.max(1.4826 * mad, 1e-9);
    const delta = 1.345 * sigma;
    // Weighted least squares with Huber weights.
    let sw = 0;
    let swx = 0;
    let swy = 0;
    let swxx = 0;
    let swxy = 0;
    for (let i = 0; i < n; i++) {
      const r = Math.abs(resid[i]!);
      const w = r <= delta ? 1 : delta / Math.max(r, 1e-12);
      sw += w;
      swx += w * x[i]!;
      swy += w * y[i]!;
      swxx += w * x[i]! * x[i]!;
      swxy += w * x[i]! * y[i]!;
    }
    const denom = sw * swxx - swx * swx;
    if (denom === 0) break;
    const nextSlope = (sw * swxy - swx * swy) / denom;
    const nextIntercept = (swy - nextSlope * swx) / sw;
    if (Math.abs(nextSlope - slope) < 1e-10 && Math.abs(nextIntercept - intercept) < 1e-10) {
      slope = nextSlope;
      intercept = nextIntercept;
      break;
    }
    slope = nextSlope;
    intercept = nextIntercept;
  }
  return { intercept, slope };
}

/** The logistic function, clipped so exp never overflows. */
export function sigmoid(z: number): number {
  const c = Math.min(30, Math.max(-30, z));
  return 1 / (1 + Math.exp(-c));
}

/**
 * Logistic regression by full-batch gradient descent on standardized inputs
 * (the caller standardizes; this function fits raw columns as given). The L2
 * penalty `lambda` applies to the coefficients, never the intercept, scaled
 * by 1/n as in the validation prototype. Fixed step and round count keep the
 * fit a pure function of the data.
 */
export function logisticFit(features: readonly (readonly number[])[], labels: readonly number[], lambda: number): { weights: number[]; intercept: number } {
  const n = features.length;
  const d = features[0]!.length;
  const weights = new Array<number>(d).fill(0);
  let intercept = 0;
  const step = 0.5;
  for (let iter = 0; iter < 300; iter++) {
    const grad = new Array<number>(d).fill(0);
    let gradB = 0;
    for (let i = 0; i < n; i++) {
      const row = features[i]!;
      let z = intercept;
      for (let j = 0; j < d; j++) z += weights[j]! * row[j]!;
      const err = sigmoid(z) - labels[i]!;
      for (let j = 0; j < d; j++) grad[j] += (row[j]! * err) / n;
      gradB += err / n;
    }
    for (let j = 0; j < d; j++) weights[j] -= step * (grad[j]! + (lambda * weights[j]!) / n);
    intercept -= step * gradB;
  }
  return { weights, intercept };
}

/** Predicted probabilities of a fitted logistic model. */
export function logisticPredict(model: { weights: number[]; intercept: number }, row: readonly number[]): number {
  let z = model.intercept;
  for (let j = 0; j < model.weights.length; j++) z += model.weights[j]! * row[j]!;
  return sigmoid(z);
}

/** The Brier score of probabilistic predictions against 0/1 labels. */
export function brier(probs: readonly number[], labels: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < probs.length; i++) s += (probs[i]! - labels[i]!) ** 2;
  return s / probs.length;
}

/** The AUC of probabilistic predictions against 0/1 labels (rank statistic, ties averaged). */
export function auc(probs: readonly number[], labels: readonly number[]): number {
  const order = probs.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p || a.i - b.i);
  const ranks = new Array<number>(probs.length);
  let k = 0;
  while (k < order.length) {
    let m = k;
    while (m + 1 < order.length && order[m + 1]!.p === order[k]!.p) m++;
    const avg = (k + 1 + (m + 1)) / 2;
    for (let t = k; t <= m; t++) ranks[order[t]!.i] = avg;
    k = m + 1;
  }
  let sumPos = 0;
  let n1 = 0;
  let n0 = 0;
  for (let i = 0; i < probs.length; i++) {
    if (labels[i] === 1) {
      sumPos += ranks[i]!;
      n1++;
    } else n0++;
  }
  if (n1 === 0 || n0 === 0) return 0.5;
  return (sumPos - (n1 * (n1 + 1)) / 2) / (n1 * n0);
}
