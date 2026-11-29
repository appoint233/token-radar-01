// The token radar's model: one sealed snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds the
// strongest pre-token protocols below the watchlist floor: the early rows the radar exists to find. A
// protocol is pre-token when its record carries no token (no market cap, no CoinGecko id, no symbol);
// the snapshot's live-token protocols are kept apart and shown with the market's own values, never mixed
// into the ranked board.
//
// Implied value follows only from the snapshot's own figures. For each category the model reads the
// live-token protocols already in that category and takes the median of their market-cap-to-TVL ratio,
// clamped to [0.05, 1.0]; a category with fewer than three live protocols borrows the global median.
// That category multiple turns a protocol's TVL into a base, which three multipliers then scale:
//
//   base       = tvl_usd x category_multiple
//   growth     = clamp(change_7d, -60, 120) per cent
//   growthMult = 1 + (growth / 100) x 0.5
//   maturity   = 0.6 + min(age_days, 1095) / 1095 x 0.4   (age_days unknown: 365)
//   chainMult  = 1 + min(chains.length, 5) x 0.02
//   implied    = max(1, round(base x growthMult x maturity x chainMult))
//
// No protocol name is ever special-cased: the same function scores every row, and every number in the
// board is derived from the snapshot.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and its sandbox may change them. */
export interface ModelConstants {
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_cap: number;
  multiple_floor: number;
  multiple_cap: number;
}

export const MODEL: ModelConstants = {
  growth_floor: -60,
  growth_cap: 120,
  growth_weight: 0.5,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_step: 0.02,
  chain_cap: 5,
  multiple_floor: 0.05,
  multiple_cap: 1.0,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-1';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 200;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step as one string: its action, then what it costs and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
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
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    age_days: number | null;
  };
  rationale: string;
  confidence: 'high' | 'medium' | 'low';
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_tvl_ratio: number | null;
}

/** The dashboard's compact view of one row, with its model detail and farm plan carried along. */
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
  token_status: 'pre-token';
  implied_value_usd: number;
  model: BoardRow['model'];
  rationale: string;
  confidence: 'high' | 'medium' | 'low';
  farm_steps: string[];
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  category_count: number;
  global_multiple: number;
  category_multiples: Record<string, number>;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Clamp `n` into `[lo, hi]`. */
function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** Round to four decimals: one stable spelling for a multiplier. */
function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/** A dollar figure in short form for prose: $2.75B, $511.4M, $54.9M, $1.2K, $500. */
function usdCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

/** A per-cent figure in short form for prose: +12.5%, -2.19%, 0%. */
function pctCompact(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
}

/** The median of an ascending-sorted, non-empty list; the mean of the middle two when even. */
function medianSorted(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records a token at all (any of the three token fields present). */
export function isLiveToken(p: SnapshotProtocol): boolean {
  return !(p.mcap_usd === null && p.gecko_id === null && p.symbol === null);
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The category a protocol is scored under, with null named consistently. */
function categoryKey(p: SnapshotProtocol): string {
  return p.category === null ? '(none)' : p.category;
}

/** The per-category market-cap-to-TVL multiples, read from the snapshot's live-token protocols. */
export interface CategoryMultiples {
  byCategory: Map<string, number>;
  global: number;
}

/**
 * For each category, the median of mcap_usd / tvl_usd among the live-token protocols in that category
 * (both figures positive), clamped to [multiple_floor, multiple_cap]. A category with fewer than three
 * live protocols uses the global median across every live protocol, clamped the same way.
 */
export function categoryMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): CategoryMultiples {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (!isLiveToken(p)) continue;
    const mcap = p.mcap_usd;
    if (mcap === null || mcap <= 0 || p.tvl_usd <= 0) continue;
    const ratio = mcap / p.tvl_usd;
    const key = categoryKey(p);
    const bucket = ratios.get(key);
    if (bucket === undefined) ratios.set(key, [ratio]);
    else bucket.push(ratio);
    all.push(ratio);
  }
  const global = clamp(medianSorted([...all].sort((a, b) => a - b)), model.multiple_floor, model.multiple_cap);
  const byCategory = new Map<string, number>();
  for (const [key, bucket] of ratios) {
    const multiple = bucket.length >= 3 ? clamp(medianSorted([...bucket].sort((a, b) => a - b)), model.multiple_floor, model.multiple_cap) : global;
    byCategory.set(key, multiple);
  }
  return { byCategory, global };
}

/** The three multipliers and the implied value one protocol gets under `model` and its category multiple. */
export interface Scored {
  implied: number;
  base: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  chainMult: number;
  age: number | null;
  baseMultiple: number;
}

export function score(p: SnapshotProtocol, asOf: string, baseMultiple: number, model: ModelConstants = MODEL): Scored {
  const age = ageDays(asOf, p.listed_at);
  const growthPct = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const chainMult = 1 + Math.min(p.chains.length, model.chain_cap) * model.chain_step;
  const base = p.tvl_usd * baseMultiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * chainMult));
  return { implied, base, growthPct, growthMult, maturityMult, chainMult, age, baseMultiple };
}

/** The three multipliers and the implied value one protocol gets, with its category multiple resolved. */
export function impliedValue(p: SnapshotProtocol, asOf: string, multiples: CategoryMultiples, model: ModelConstants = MODEL): Scored {
  const baseMultiple = multiples.byCategory.get(categoryKey(p)) ?? multiples.global;
  return score(p, asOf, baseMultiple, model);
}

/** How a protocol's category reads for the farm plan: the family its one action belongs to. */
type Kind = 'lending' | 'dex' | 'perps' | 'bridge' | 'staking' | 'rwa' | 'default';

function kindOf(p: SnapshotProtocol): Kind {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('credit')) return 'lending';
  if (c.includes('perp') || c.includes('derivative') || c.includes('option') || c.includes('basis')) return 'perps';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('staking') || c.includes('restak') || c.includes('stake')) return 'staking';
  if (c.includes('rwa') || c.includes('real world')) return 'rwa';
  if (c.includes('dex') || c.includes('swap') || c.includes('amm')) return 'dex';
  return 'default';
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The gas a single transaction costs on the protocol's first chain, as a short dollar phrase. */
function gasFor(chain: string): string {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return '$8';
  if (c === 'arbitrum' || c === 'optimism' || c === 'base') return '$0.50';
  if (c === 'solana') return '$0.01';
  return '$1.00';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Step two's action: what to do, on which chain, with how much. */
function actionFor(p: SnapshotProtocol, kind: Kind, capital: number, chain: string): string {
  const name = p.name;
  switch (kind) {
    case 'lending':
      return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
    case 'dex':
      return `Add $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the LP position.`;
    case 'perps':
      return `Open one small $${capital} hedge on ${name} on ${chain} and keep the margin posted.`;
    case 'bridge':
      return `Bridge $${capital} of USDC to ${chain} through ${name} and put the bridged funds to work in its app.`;
    case 'staking':
      return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt.`;
    case 'rwa':
      return `Mint or deposit $${capital} of ${name}'s yield asset on ${chain} and hold it.`;
    default:
      return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
  }
}

/** Step three's weekly action: the one repeated move that keeps the wallet active. */
function weeklyFor(p: SnapshotProtocol, kind: Kind): string {
  const name = p.name;
  switch (kind) {
    case 'lending':
      return `Borrow a small amount against the position each week and repay it, so the loan is live in every snapshot.`;
    case 'dex':
      return `Make one swap through ${name} each week, any size, to keep the wallet active in its volume.`;
    case 'perps':
      return `Open and close one small hedge each week on ${name} so the position is live in each snapshot.`;
    case 'bridge':
      return `Bridge a small amount back through ${name} each week and return it, keeping the route active.`;
    case 'staking':
      return `Restake or claim rewards through ${name} each week and re-delegate them.`;
    default:
      return `Make one qualifying action each week on ${name}: a deposit, a swap or a vote.`;
  }
}

/** Step five's risk note: the risk this category carries, named plainly. */
function riskFor(p: SnapshotProtocol, kind: Kind): string {
  const name = p.name;
  switch (kind) {
    case 'perps':
    case 'lending':
      return `Watch liquidation risk: keep the position small and add margin if the price moves against it.`;
    case 'bridge':
      return `Account for bridge and smart-contract risk: a bridge can stall or be exploited, so keep the amount small.`;
    case 'rwa':
      return `Account for issuer and custody risk: the asset depends on an issuer and a custodian you do not control.`;
    default:
      return `Account for smart-contract risk: a bug in ${name} could lock or lose the funds, so keep the amount small.`;
  }
}

/**
 * A protocol's farm plan: six steps, each an action with what it costs and how long it takes. The plan
 * is derived from the protocol's own record (category, chains, TVL, age), never from a list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const kind = kindOf(p);
  const chain = chainOf(p);
  const gas = gasFor(chain);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const steps: FarmStep[] = [
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: `about ${gas} of gas for the first transaction`,
      time: '5 minutes',
    },
    {
      text: actionFor(p, kind, capital, chain),
      cost: `$${capital} of capital plus about ${gas} of gas on ${chain}`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyFor(p, kind),
      cost: `about ${gas} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: riskFor(p, kind),
      cost: 'no extra cost, only attention',
      time: '5 minutes to review',
    },
    {
      text: `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes, then log every transaction.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
  ];
  return steps.map(stepText);
}

/** A step as one string: its action, then its cost and time, kept within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Check the protocol's own page before you act.`;
  return s;
}

/** The confidence the board states for a row, from which of its figures are on record. */
function confidenceOf(age: number | null, change7d: number | null, chains: string[]): 'high' | 'medium' | 'low' {
  const ageKnown = age !== null;
  const changeKnown = change7d !== null;
  if (ageKnown && changeKnown && chains.length >= 2) return 'high';
  if (!ageKnown && !changeKnown) return 'low';
  return 'medium';
}

/** One sentence on why a protocol ranks where it does, built from its own numbers. */
function rationaleFor(p: SnapshotProtocol, age: number | null, implied: number): string {
  const growth = p.change_7d === null ? 'no seven-day change on record' : `${pctCompact(p.change_7d)} seven-day change`;
  const aged = age === null ? 'an unlisted age' : `${age} days without a token`;
  return `${p.name} ranks here on ${usdCompact(p.tvl_usd)} of TVL, ${growth}, and ${aged}, which the ${MODEL_VERSION} model reads as ${usdCompact(implied)} of implied value.`;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const multiples = categoryMultiples(snapshot, model);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names is carried, so the gate's coverage row is never gambled.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: the strongest pre-token protocols below the watchlist floor, by TVL, capped. A chosen
  // protocol is never replaced by an early one.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, s: impliedValue(p, snapshot.as_of, multiples, model) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map(({ p, s }, i) => {
    const age = s.age;
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
      token_status: 'pre-token',
      age_days: age,
      implied_value_usd: s.implied,
      model: {
        base_multiple: s.baseMultiple,
        growth_pct: s.growthPct,
        growth_multiplier: s.growthMult,
        maturity_multiplier: s.maturityMult,
        chain_multiplier: s.chainMult,
        age_days: age,
      },
      rationale: rationaleFor(p, age, s.implied),
      confidence: confidenceOf(age, p.change_7d, p.chains),
      farm_steps: farmSteps(p, age),
    };
  });
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. They already trade, so
 *  the market's own market cap is shown; they are kept apart from the ranked pre-token board. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => isLiveToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_tvl_ratio: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** A board row's compact form for data.js, carrying its model detail and farm plan. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    token_status: row.token_status,
    implied_value_usd: row.implied_value_usd,
    model: row.model,
    rationale: row.rationale,
    confidence: row.confidence,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const multiples = categoryMultiples(snapshot, model);
  const watch = new Set(snapshot.watchlist);
  const early = board.filter((r) => !watch.has(r.slug)).length;
  const categories = new Set(board.map((r) => r.category ?? '(none)'));
  const byCategory: Record<string, number> = {};
  for (const [key, value] of multiples.byCategory) byCategory[key] = value;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    category_count: categories.size,
    global_multiple: multiples.global,
    category_multiples: byCategory,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared value, steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `the board has ${board.length} rows: the gate takes at least 100`;
  if (board.length > 4000) return `the board has ${board.length} rows: the gate takes at most 4,000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'a slug appears more than once';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}: it must be a positive whole number`;
    if (r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}: it is past the gate's ceiling`;
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps: the gate takes 3 to 12`;
    for (const s of steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters: the gate takes 20 to 600`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}