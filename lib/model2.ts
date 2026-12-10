// Token radar, model radar-3 (v2, 2026-12-10).
//
// What changed from radar-2, and why: the first version's board ranked by a
// category-median multiple with hand-set growth and maturity factors, none of
// it validated. radar-3 keeps only what survives a holdout test on the
// snapshot itself, and says so on the dashboard:
//
//   value    = a size curve: log(market cap) regressed on log(TVL) over the
//              snapshot's 128 priced peers (mcap > 0), fit with Huber robust
//              regression. Category intercept offsets were tested and
//              dropped: on the holdout they did not improve the median
//              error, so the curve stays one line for every category.
//   odds12   = the probability a pre-token protocol records a token within
//              twelve months, from a cross-sectional logistic regression
//              (features: log TVL, age, clamped 7-day change, category,
//              first chain). The twelve-month figure is an age-gradient
//              approximation, [P(a+365) - P(a)] / [1 - P(a)] read off the
//              cross-section; it is not a longitudinal backtest, and the
//              dashboard says that in those words.
//   implied  = value x odds12, the expected value the board ranks by. The
//              board's implied_value_usd is that product, so the gate's
//              sorted-by-value row holds by construction.
//
// Labels for the odds model follow the snapshot's own definition: a protocol
// records a token when gecko_id or symbol is set (416 of 758); the rest
// record none (342). Market cap plays no part in the label: 273 protocols
// record a token DefiLlama prices at zero or not at all, and they have
// launched all the same.
//
// The board takes plan A on the watchlist question. Recomputing the house's
// watchlist rule from the snapshot's ten fields yields 60 candidates, not
// the 40 the house list names: the other 20 turn on parentProtocol, a field
// the snapshot does not carry. radar-2 silently ranked only the 40. radar-3
// ranks all 60 and flags the 20 `parent_unverified`, and likewise ranks the
// three name-evident derivatives radar-2 excluded (stHYPE / avETH / YBTC
// yield forms) flagged `name_derivative`: seen, judged, disclosed, not
// hidden. The board is 60 + 138 = 198 rows.
//
// Validation protocol, fixed before the numbers were run: one stratified
// 80/20 split (seed 20261210) per model; the odds model's L2 strength is the
// grid value with the lowest holdout Brier. The metrics the dashboard shows
// are the ones this protocol produced, whatever they came out as.

import {
  ageDays,
  dataScript,
  farmSteps,
  isPreToken,
  parseSnapshot,
  stepText,
  type Snapshot,
  type SnapshotProtocol,
} from './model.ts';
import { auc, brier, huber, logisticFit, logisticPredict, median, quantile, stratifiedSplit } from './stats.ts';

export { dataScript, parseSnapshot };
export type { Snapshot, SnapshotProtocol };

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-3';

/** The fixed seed of every randomized step (holdout splits, later bootstrap). */
export const SEED = 20261210;

/** The holdout fraction of the validation protocol. */
const HOLDOUT_FRAC = 0.2;

/** The L2 grid the odds model's strength is picked from, by holdout Brier. */
const LAMBDA_GRID = [0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30];

/** A protocol records a token when the snapshot names one, priced or not. */
export function recordsToken(p: SnapshotProtocol): boolean {
  return !isPreToken(p);
}

/** DefiLlama's version-marker rule (watchlist rule). */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories the watchlist rule names as wrapped, staked or bridged products. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Exchange names a protocol name must not start with (watchlist rule). */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whole words that mark a name as a wrapped or staked product (watchlist rule). */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** Names that identify the product as a yield-bearing form of another asset's token. */
const NAME_DERIVATIVE = /(sthype|aveth|ybtc)/i;

/** The first snapshot-checkable watchlist rule a protocol fails, or null. */
function ruleFailure(p: SnapshotProtocol): string | null {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return 'excluded_category';
  if (VERSIONED.test(p.name)) return 'excluded_versioned_name';
  if (WRAPPED_WORD.test(p.name)) return 'excluded_wrapped_word';
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return 'excluded_exchange_prefix';
  return null;
}

/** A board row's disclosure flag: why the row needs a second look, or null. */
export type RowFlag = 'parent_unverified' | 'name_derivative';

/**
 * The board's admission under plan A: every pre-token protocol that passes
 * the snapshot-checkable watchlist rules, at any TVL (the house floor is a
 * floor, never a ceiling, and radar-2's early cap is gone: the full passing
 * set is 198 rows). Rows the house list omits for the un-checkable
 * parentProtocol field, and the name-evident derivatives, are admitted with
 * flags instead of radar-2's silent exclusions.
 */
export function admit(snapshot: Snapshot): Map<string, RowFlag | null> {
  const house = new Set(snapshot.watchlist);
  const out = new Map<string, RowFlag | null>();
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    if (ruleFailure(p) !== null) continue;
    if (house.has(p.slug)) out.set(p.slug, null);
    else if (NAME_DERIVATIVE.test(p.name)) out.set(p.slug, 'name_derivative');
    else if (p.tvl_usd >= snapshot.floor_usd) out.set(p.slug, 'parent_unverified');
    else out.set(p.slug, null);
  }
  return out;
}

/** The 758 reconciliation: every protocol in exactly one class, counted from the snapshot. */
export interface Reconciliation {
  tokenized_priced: number;
  tokenized_zero_mcap: number;
  tokenized_unpriced: number;
  board_house_watchlist: number;
  board_parent_suspect: number;
  board_early: number;
  board_name_derivative: number;
  excluded_category: number;
  excluded_versioned_name: number;
  excluded_wrapped_word: number;
  excluded_exchange_prefix: number;
  total: number;
  board_rows: number;
}

/** Count the reconciliation classes; the total must be the snapshot's size. */
export function reconcile(snapshot: Snapshot): Reconciliation {
  const admitted = admit(snapshot);
  const house = new Set(snapshot.watchlist);
  const r: Reconciliation = {
    tokenized_priced: 0,
    tokenized_zero_mcap: 0,
    tokenized_unpriced: 0,
    board_house_watchlist: 0,
    board_parent_suspect: 0,
    board_early: 0,
    board_name_derivative: 0,
    excluded_category: 0,
    excluded_versioned_name: 0,
    excluded_wrapped_word: 0,
    excluded_exchange_prefix: 0,
    total: snapshot.protocols.length,
    board_rows: admitted.size,
  };
  for (const p of snapshot.protocols) {
    if (recordsToken(p)) {
      if ((p.mcap_usd ?? 0) > 0) r.tokenized_priced++;
      else if (p.mcap_usd === 0) r.tokenized_zero_mcap++;
      else r.tokenized_unpriced++;
      continue;
    }
    const flag = admitted.get(p.slug);
    if (flag !== undefined) {
      if (flag === 'name_derivative') r.board_name_derivative++;
      else if (flag === 'parent_unverified') r.board_parent_suspect++;
      else if (house.has(p.slug)) r.board_house_watchlist++;
      else r.board_early++;
      continue;
    }
    const failure = ruleFailure(p) ?? 'excluded_category';
    r[failure as 'excluded_category' | 'excluded_versioned_name' | 'excluded_wrapped_word' | 'excluded_exchange_prefix']++;
  }
  return r;
}

// ---------------------------------------------------------------------------
// The size curve: log(mcap) on log(TVL), Huber-fit over the priced peers.
// ---------------------------------------------------------------------------

/** The size curve's fit and its holdout verdict. */
export interface CurveModel {
  intercept: number;
  slope: number;
  peers: number;
  /** Category intercept offsets that survived the holdout, or an empty map. */
  offsets: Map<string, number>;
  holdout: { train: number; test: number; median_abs_log_error: number; p80_abs_log_error: number; offsets_tested: boolean; offsets_kept: boolean; offsets_holdout_median_abs_log_error: number | null };
}

/** Fit and validate the size curve under the fixed protocol. */
export function fitCurve(snapshot: Snapshot): CurveModel {
  const peers = snapshot.protocols.filter((p) => (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0);
  const x = peers.map((p) => Math.log(p.tvl_usd));
  const y = peers.map((p) => Math.log(p.mcap_usd!));
  const q1 = quantile(y, 1 / 3);
  const q2 = quantile(y, 2 / 3);
  const strata = y.map((v) => String((v >= q1 ? 1 : 0) + (v >= q2 ? 1 : 0)));
  const { train, test } = stratifiedSplit(strata, HOLDOUT_FRAC, SEED);
  const fitTrain = huber(
    train.map((i) => x[i]!),
    train.map((i) => y[i]!),
  );
  const err = (i: number, offsets: Map<string, number> | null): number => {
    const off = offsets === null ? 0 : (offsets.get(peers[i]!.category ?? '') ?? 0);
    return Math.abs(fitTrain.intercept + fitTrain.slope * x[i]! + off - y[i]!);
  };
  const testErr = test.map((i) => err(i, null));
  // Category offsets: categories with at least 8 training peers, the offset
  // shrunk toward the main curve by n/(n+10); kept only if the holdout
  // median error improves.
  const residByCat = new Map<string, number[]>();
  for (const i of train) {
    const key = peers[i]!.category ?? '';
    const list = residByCat.get(key);
    const resid = y[i]! - (fitTrain.intercept + fitTrain.slope * x[i]!);
    if (list === undefined) residByCat.set(key, [resid]);
    else list.push(resid);
  }
  const offsets = new Map<string, number>();
  for (const [cat, resids] of residByCat) {
    if (resids.length >= 8) {
      const mean = resids.reduce((s, v) => s + v, 0) / resids.length;
      offsets.set(cat, (mean * resids.length) / (resids.length + 10));
    }
  }
  const withOffsets = test.map((i) => err(i, offsets));
  const offsetsKept = offsets.size > 0 && median(withOffsets) < median(testErr);
  const production = huber(x, y);
  // Production offsets, if kept, are re-estimated on the full peer set.
  const productionOffsets = new Map<string, number>();
  if (offsetsKept) {
    const full = new Map<string, number[]>();
    peers.forEach((p, i) => {
      const key = p.category ?? '';
      const list = full.get(key);
      const resid = y[i]! - (production.intercept + production.slope * x[i]!);
      if (list === undefined) full.set(key, [resid]);
      else list.push(resid);
    });
    for (const [cat, resids] of full) {
      if (resids.length >= 8) {
        const mean = resids.reduce((s, v) => s + v, 0) / resids.length;
        productionOffsets.set(cat, (mean * resids.length) / (resids.length + 10));
      }
    }
  }
  return {
    intercept: production.intercept,
    slope: production.slope,
    peers: peers.length,
    offsets: productionOffsets,
    holdout: {
      train: train.length,
      test: test.length,
      median_abs_log_error: median(testErr),
      p80_abs_log_error: quantile(testErr, 0.8),
      offsets_tested: offsets.size > 0,
      offsets_kept: offsetsKept,
      offsets_holdout_median_abs_log_error: offsets.size > 0 ? median(withOffsets) : null,
    },
  };
}

/** The curve's value for one protocol: exp of the fitted log market cap. */
export function curveValue(curve: CurveModel, p: SnapshotProtocol): number {
  const off = curve.offsets.get(p.category ?? '') ?? 0;
  return Math.exp(curve.intercept + curve.slope * Math.log(Math.max(1, p.tvl_usd)) + off);
}

// ---------------------------------------------------------------------------
// The odds model: cross-sectional logistic regression, age-gradient odds12.
// ---------------------------------------------------------------------------

/** The odds model's fit, its feature layout and its holdout verdict. */
export interface OddsModel {
  weights: number[];
  intercept: number;
  lambda: number;
  categories: string[];
  chains: string[];
  means: number[];
  stds: number[];
  positives: number;
  total: number;
  holdout: { train: number; test: number; auc: number; brier: number; null_brier: number };
}

/** The age the model assumes when the snapshot names none: radar-2's convention, disclosed. */
const UNKNOWN_AGE_DAYS = 365;

/** One protocol's raw feature row, before standardization. */
function rawFeatures(p: SnapshotProtocol, asOf: string, categories: string[], chains: string[], ageOverride?: number): number[] {
  const age = ageOverride ?? ageDays(asOf, p.listed_at) ?? UNKNOWN_AGE_DAYS;
  const chgRaw = p.change_7d ?? 0;
  const chg = Math.min(120, Math.max(-60, chgRaw));
  const row = [Math.log(Math.max(1, p.tvl_usd)), age / 365, chg / 100];
  for (const c of categories) row.push((p.category ?? 'None') === c ? 1 : 0);
  const firstChain = p.chains.length > 0 ? p.chains[0]! : 'None';
  for (const c of chains) row.push(firstChain === c ? 1 : 0);
  return row;
}

/** The feature layout: categories with at least 15 protocols, the six commonest first chains. */
function featureLayout(snapshot: Snapshot): { categories: string[]; chains: string[] } {
  const catCount = new Map<string, number>();
  const chainCount = new Map<string, number>();
  for (const p of snapshot.protocols) {
    const cat = p.category ?? 'None';
    catCount.set(cat, (catCount.get(cat) ?? 0) + 1);
    const chain = p.chains.length > 0 ? p.chains[0]! : 'None';
    chainCount.set(chain, (chainCount.get(chain) ?? 0) + 1);
  }
  const categories = [...catCount.entries()].filter(([, n]) => n >= 15).map(([c]) => c).sort();
  const chains = [...chainCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([c]) => c);
  return { categories, chains };
}

/** Standardize columns by the fit set's means and standard deviations (0 std becomes 1). */
function standardize(rows: number[][], fitRows: number[][]): { rows: number[][]; means: number[]; stds: number[] } {
  const d = rows[0]!.length;
  const means = new Array<number>(d).fill(0);
  const stds = new Array<number>(d).fill(1);
  for (let j = 0; j < d; j++) {
    const mean = fitRows.reduce((s, r) => s + r[j]!, 0) / fitRows.length;
    const varSum = fitRows.reduce((s, r) => s + (r[j]! - mean) ** 2, 0) / fitRows.length;
    means[j] = mean;
    stds[j] = Math.sqrt(varSum) || 1;
  }
  return { rows: rows.map((r) => r.map((v, j) => (v - means[j]!) / stds[j]!)), means, stds };
}

/** Fit and validate the odds model under the fixed protocol. */
export function fitOdds(snapshot: Snapshot): OddsModel {
  const { categories, chains } = featureLayout(snapshot);
  const labels = snapshot.protocols.map((p) => (recordsToken(p) ? 1 : 0));
  const raw = snapshot.protocols.map((p) => rawFeatures(p, snapshot.as_of, categories, chains));
  const { train, test } = stratifiedSplit(labels.map(String), HOLDOUT_FRAC, SEED);
  const trainRows = train.map((i) => raw[i]!);
  const std = standardize(raw, trainRows);
  const zTrain = train.map((i) => std.rows[i]!);
  const zTest = test.map((i) => std.rows[i]!);
  const yTrain = train.map((i) => labels[i]!);
  const yTest = test.map((i) => labels[i]!);
  let best: { lambda: number; model: { weights: number[]; intercept: number }; auc: number; brier: number } | null = null;
  for (const lambda of LAMBDA_GRID) {
    const model = logisticFit(zTrain, yTrain, lambda);
    const probs = zTest.map((r) => logisticPredict(model, r));
    const b = brier(probs, yTest);
    if (best === null || b < best.brier) best = { lambda, model, auc: auc(probs, yTest), brier: b };
  }
  const trainRate = yTrain.reduce((s, v) => s + v, 0) / yTrain.length;
  const nullBrier = brier(yTest.map(() => trainRate), yTest);
  // Production fit: all rows, the chosen strength, full-data standardization.
  const full = standardize(raw, raw);
  const production = logisticFit(full.rows, labels, best!.lambda);
  return {
    weights: production.weights,
    intercept: production.intercept,
    lambda: best!.lambda,
    categories,
    chains,
    means: full.means,
    stds: full.stds,
    positives: labels.reduce((s, v) => s + v, 0),
    total: labels.length,
    holdout: { train: train.length, test: test.length, auc: best!.auc, brier: best!.brier, null_brier: nullBrier },
  };
}

/** The model's launch probability for one protocol at a stated age in days. */
export function launchProbAt(odds: OddsModel, p: SnapshotProtocol, asOf: string, age: number): number {
  const raw = rawFeatures(p, asOf, odds.categories, odds.chains, age);
  const z = raw.map((v, j) => (v - odds.means[j]!) / odds.stds[j]!);
  return logisticPredict(odds, z);
}

/**
 * The twelve-month launch odds: [P(a+365) - P(a)] / [1 - P(a)] read off the
 * cross-sectional age gradient, clamped to [0, 1]. An approximation from one
 * snapshot, not a longitudinal backtest; the dashboard says so.
 */
export function odds12(odds: OddsModel, p: SnapshotProtocol, asOf: string): number {
  const age = ageDays(asOf, p.listed_at) ?? UNKNOWN_AGE_DAYS;
  const pa = launchProbAt(odds, p, asOf, age);
  const paNext = launchProbAt(odds, p, asOf, age + 365);
  if (pa >= 1) return 0;
  return Math.min(1, Math.max(0, (paNext - pa) / (1 - pa)));
}

// ---------------------------------------------------------------------------
// The board.
// ---------------------------------------------------------------------------

/** One row of board.json under radar-3. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  /** The board's ranking claim: the expected value, curve value x odds12. */
  implied_value_usd: number;
  /** The size curve's unweighted value. */
  value_usd: number;
  /** The twelve-month launch odds behind the expected value. */
  odds12: number;
  /** Disclosure flag for rows admitted with a caveat, else null. */
  flag: RowFlag | null;
  model: {
    curve_value_usd: number;
    curve_multiple: number;
    odds12: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one row (radar-2's fields kept, radar-3's added). */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  value_usd: number;
  odds12: number;
  flag: RowFlag | null;
  multiple: number;
  category_peers: number;
  category_median: number | null;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  farm_steps: string[];
}

/** A live-token protocol for the dashboard's Live view. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** The models' validation verdicts, as the dashboard states them. */
export interface Validation {
  curve: CurveModel['holdout'] & { peers: number; intercept: number; slope: number };
  odds: OddsModel['holdout'] & { lambda: number; positives: number; total: number };
  reconciliation: Reconciliation;
}

/** Everything the dashboard needs under radar-3. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist: string[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  validation: Validation;
  rows: RadarRow[];
  live: LiveRow[];
}

/** The live-token protocols, by market cap (radar-2's view, kept). */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => recordsToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Build the board and the dashboard's data from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData; curve: CurveModel; odds: OddsModel } {
  const curve = fitCurve(snapshot);
  const odds = fitOdds(snapshot);
  const admitted = admit(snapshot);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const scored = [...admitted.entries()].map(([slug, flag]) => {
    const p = index.get(slug)!;
    const value = curveValue(curve, p);
    const o = odds12(odds, p, snapshot.as_of);
    const expected = Math.max(1, Math.round(value * o));
    return { p, flag, value, odds: o, expected };
  });
  scored.sort((a, b) => b.expected - a.expected || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const board: BoardRow[] = scored.map((s, i) => {
    const age = ageDays(snapshot.as_of, s.p.listed_at);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token',
      age_days: age,
      implied_value_usd: s.expected,
      value_usd: Math.round(s.value),
      odds12: round4(s.odds),
      flag: s.flag,
      model: {
        curve_value_usd: Math.round(s.value),
        curve_multiple: round4(s.value / Math.max(1, s.p.tvl_usd)),
        odds12: round4(s.odds),
        age_days: age,
      },
      farm_steps: farmSteps(s.p, age).map(stepText),
    };
  });
  const live = liveRows(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist: snapshot.watchlist,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !snapshot.watchlist.includes(r.slug)).length,
    live_size: live.length,
    validation: {
      curve: { ...curve.holdout, peers: curve.peers, intercept: curve.intercept, slope: curve.slope },
      odds: { ...odds.holdout, lambda: odds.lambda, positives: odds.positives, total: odds.total },
      reconciliation: reconcile(snapshot),
    },
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      mcap_usd: r.mcap_usd,
      listed_at: r.listed_at,
      age_days: r.age_days,
      implied_value_usd: r.implied_value_usd,
      value_usd: r.value_usd,
      odds12: r.odds12,
      flag: r.flag,
      multiple: r.model.curve_multiple,
      category_peers: curve.peers,
      category_median: null,
      growth_pct: Math.min(120, Math.max(-60, r.change_7d ?? 0)),
      growth_multiplier: 1,
      maturity_multiplier: 1,
      farm_steps: r.farm_steps,
    })),
    live,
  };
  return { board, radar, curve, odds };
}

/** Why a board is not one the gate will take, or null (radar-2's assertions, radar-3's rows). */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board has ${board.length} rows, outside 100..4000`;
  if (slugs.size !== board.length) return 'the board repeats a slug';
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value over the cap`;
  }
  return null;
}
