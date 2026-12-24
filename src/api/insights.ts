/**
 * Insights domain (Layer 1). Read-only account + media insights, built on the
 * post-2025-01-08 metric set (views-centric; `impressions`/`video_views` are
 * gone; `profile_views`/`website_clicks` lost only their time series and are
 * offered as totals, CC-INS-42 and CC-INS-45). Pure functions over the
 * injected {@link IgRequestFn} seam — no `core/http`/`core/auth` imports.
 *
 * This file is the fetch code. The metric catalogue — vocabularies, defaults,
 * the per-type matrix and the checks against it — lives in
 * `api/insights-catalogue.ts` and is re-exported below, so every importer keeps
 * this module path.
 *
 * Corner cases owned here (docs/corner-cases.md §6). All eight rows of that
 * section are accounted for across the two files, including the two neither
 * decides, so a reader can tell "not our problem" from "we forgot" (CC-PROC-192).
 * The catalogue's header lists the ones it decides; the rest are here:
 *  - CC-INS-3: `since`/`until` outside the 90-day retention are refused (fully
 *    out of window) or clamped + flagged (partially in window).
 *  - CC-INS-8: CC-INS-3's refusal keys on the window's END alone, so the
 *    `since`-less "everything up to <date>" shape is refused here too instead of
 *    being spent on Graph and answered with an indistinguishable empty result.
 * The CC-INS-26/27 rows (docs/corner-cases.md) are combination rules taken
 * from Meta's metrics table: a window that must not end before it starts (26),
 * and `period=lifetime` on the demographics request (27).
 * CC-INS-1/5/6 are honest tool-description text + propagated `InstagramError`
 * from the mapping layer (`core/errors.ts`), not client-side logic here.
 * CC-INS-4 — which timezone Meta cuts the daily buckets in — is still open, and
 * it is open here in the strong sense: no timezone conversion happens anywhere
 * in this module. The caller's epochs go out as supplied (the retention clamp
 * is the only value this file ever rewrites), so whatever a live call settles
 * lands in the tool descriptions, not in this layer.
 * The later CC-INS rows (9 onwards) sit in the post-M5 register rather than in
 * §6 and are cited at the individual sites they constrain.
 */
import { InstagramError } from '../core/types.js';
import type { AuthPath, GraphPaging, IgRequestFn, IgRequestOptions } from '../core/types.js';
import {
  ACCOUNT_BREAKDOWN_METRICS,
  DEFAULT_ACCOUNT_METRICS,
  DEFAULT_MEDIA_METRICS,
  DEFAULT_TIME_SERIES_METRICS,
  MEDIA_BREAKDOWN_METRICS,
  MEDIA_DEFAULT_METRICS_BY_TYPE,
  RETENTION_DAYS,
  VIEWERS_RETENTION_DAYS,
  validateAccountMetricType,
  validateAccountMetricsForPath,
  validateBreakdownMetrics,
  validateMediaMetrics,
  validateDemographicRequest,
  validateMediaMetricsForPath,
} from './insights-catalogue.js';
import type {
  AccountBreakdown,
  AccountMetric,
  AccountPeriod,
  DemographicBreakdown,
  DemographicMetric,
  DemographicTimeframe,
  MediaBreakdown,
  MediaMetric,
  MetricType,
} from './insights-catalogue.js';

// The catalogue is part of this module's surface: importers name its
// vocabularies, types and checks through `api/insights.js`.
export * from './insights-catalogue.js';

// --- Graph insights wire shapes --------------------------------------------

/** One row of a `total_value.breakdowns[]` result. */
export interface InsightBreakdownResult {
  dimension_values: string[];
  value: number;
}

/** A `total_value.breakdowns[]` entry (dimension keys + result rows). */
export interface InsightBreakdown {
  dimension_keys?: string[];
  results?: InsightBreakdownResult[];
}

/** Aggregated value for a `metric_type=total_value` metric. */
export interface InsightTotalValue {
  value?: number;
  breakdowns?: InsightBreakdown[];
}

/** A per-interval value for a time-series metric. */
export interface InsightValue {
  value: number | Record<string, number>;
  end_time?: string;
}

/** A single insights metric object as returned by Graph. */
export interface InsightMetric {
  name: string;
  period?: string;
  title?: string;
  description?: string;
  id?: string;
  values?: InsightValue[];
  total_value?: InsightTotalValue;
}

// --- Helpers ----------------------------------------------------------------

/** Account-level insights target `/{ig-id}/insights`; the id must be resolved. */
function requireAccountId(accountId: string | undefined): string {
  if (accountId === undefined || accountId === '') {
    throw new InstagramError(
      'No Instagram account ID resolved for this profile. Set IG_ACCOUNT_ID (or a profile-scoped account ID) so account-level insights can target /{ig-id}/insights.',
      { kind: 'validation' },
    );
  }
  return accountId;
}

/**
 * The metric list with each name kept once, in first-occurrence order. A caller
 * that names a metric twice (`['reach', 'reach']`) asked for it once: joined
 * as-is the wire carried `metric=reach,reach`, and {@link findMissingMetrics}
 * listed a metric Graph left out twice in `missingMetrics`. De-duplicated
 * silently — the output shape is unchanged and the request means the same.
 */
export function uniqueMetrics<T extends string>(metrics: readonly T[]): T[] {
  return [...new Set(metrics)];
}

/**
 * The requested metric names Graph returned no row for, in request order.
 *
 * Graph answers a multi-metric insights call with one row per metric it has data
 * for and simply leaves the rest out — an account below a threshold, a metric
 * not yet computed for fresh media, a metric Meta stopped serving. Without this
 * list the model reads "no row for `shares`" as nothing at all, and a summary
 * built on the rows that did arrive states a partial picture as a whole one (or
 * worse, reports the gap as zero). A row counts only when it is an object whose
 * `name` is a string — the same test `tools/insights.ts` applies before it
 * publishes a row — so a metric whose row is unpublishable is reported missing
 * rather than silently vanishing between the two layers. A `data` that is not a
 * list (the body is a cast, not a proof) means every requested metric is missing.
 */
export function findMissingMetrics(requested: readonly string[], data: unknown): string[] {
  const returned = new Set<string>();
  if (Array.isArray(data)) {
    for (const row of data as unknown[]) {
      if (typeof row === 'object' && row !== null && !Array.isArray(row)) {
        const name = (row as Record<string, unknown>).name;
        if (typeof name === 'string') returned.add(name);
      }
    }
  }
  return requested.filter((m) => !returned.has(m));
}

/** The note published beside a non-empty {@link findMissingMetrics} list. */
export function missingMetricsNote(missing: readonly string[]): string {
  return (
    `Instagram returned no data for the requested metric(s): ${missing.join(', ')}. ` +
    'They are absent from metrics, not zero.'
  );
}

/** Query parameters that carry a credential and never belong in a result. */
const CREDENTIAL_PARAMS = ['access_token', 'appsecret_proof'] as const;

/**
 * Strip credentials out of a Graph `paging` block before it is returned.
 *
 * Graph's `paging.next` / `paging.previous` are complete request URLs, and Graph
 * builds them from the request it was sent — `access_token` and, with an app
 * secret configured, `appsecret_proof` included. The account-insights result
 * hands `paging` back as delivered, so without this the operator's token would
 * ride into the model's context inside a URL. The registry's result redactor
 * masks known token shapes on the way out, but that is the last line, not the
 * only one: this layer knows exactly which parameters are credentials and has no
 * reason to pass them up at all. Only a string that parses as a URL AND carries
 * one of those parameters is rewritten; anything else (cursors, a non-URL
 * string, a non-object `paging`) is returned untouched, and the block is copied
 * rather than mutated.
 */
export function sanitizePaging(paging: unknown): unknown {
  if (typeof paging !== 'object' || paging === null || Array.isArray(paging)) return paging;
  const out: Record<string, unknown> = { ...(paging as Record<string, unknown>) };
  for (const key of ['next', 'previous']) {
    const value = out[key];
    if (typeof value !== 'string') continue;
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      continue;
    }
    if (!CREDENTIAL_PARAMS.some((p) => url.searchParams.has(p))) continue;
    for (const p of CREDENTIAL_PARAMS) url.searchParams.delete(p);
    out[key] = url.toString();
  }
  return out;
}

/**
 * The note published beside {@link findMissingMetrics} when the metric list
 * itself was unreadable (CC-INS-22): every requested metric is then unknown,
 * which is not the same fact as Instagram having no row for it.
 */
export function unreadableMetricsNote(missing: readonly string[]): string {
  return (
    'Instagram returned the metric list in a shape that is not a list, so none of the ' +
    `requested metric(s) could be read: ${missing.join(', ')}. They are unknown, not zero.`
  );
}

/** One insights answer as far as it could be read (see {@link readInsightsBody}). */
interface InsightsRead {
  /** The rows of `data`; empty for an absent or unreadable `data`. */
  rows: InsightMetric[];
  /** True when `data` was present but not a list (`null` included). */
  unreadable: boolean;
  /** The wire `paging`, as delivered (not yet sanitised). */
  paging: unknown;
}

/**
 * The cast wire body of an insights read -> its rows, and whether they could be
 * read at all.
 *
 * `req` casts the body rather than validating it, so a `GraphListResponse`'s
 * `data: T[]` promises nothing. A body that is not an object at all (JSON `null`, a number,
 * a text body, a list) is no insights answer, and is refused as a malformed one
 * — the same `upstream` refusal `get_account` and `get_comment` give
 * (CC-DATA-83..85, CC-DATA-86). `null` used to throw a raw TypeError on
 * `.data`, whose engine text reached the caller, and a scalar or a list read as
 * an answer that simply had no rows.
 *
 * An object with no `data` is Graph's empty answer and reads as no rows, as
 * before (CC-INS-17). A `data` that is present but not a list — `null`
 * included — is the CC-DATA-69/CC-DATA-81 rule: it is said, not passed off as an
 * empty result. It used to be handed up as `metrics` untouched (an object where
 * the type says list) and its metrics reported as "no data, absent, not zero",
 * which states an unreadable answer as a known one (CC-INS-22). The call
 * still survives — `paging` may be perfectly good — with `metrics: []`, every
 * requested metric in `missingMetrics`, and {@link unreadableMetricsNote}.
 */
function readInsightsBody(body: unknown): InsightsRead {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new InstagramError('Instagram returned no insights object. Retry later.', {
      kind: 'upstream',
    });
  }
  const wire = body as { data?: unknown; paging?: unknown };
  const data = wire.data;
  if (data === undefined) return { rows: [], unreadable: false, paging: wire.paging };
  if (!Array.isArray(data)) return { rows: [], unreadable: true, paging: wire.paging };
  return { rows: data as InsightMetric[], unreadable: false, paging: wire.paging };
}

/**
 * The requested metrics that cannot be read off `read`, and the note that says
 * why: all of them with {@link unreadableMetricsNote} when the list itself was
 * unreadable, else the rowless ones with {@link missingMetricsNote}.
 */
function missingFrom(
  requested: readonly string[],
  read: InsightsRead,
): { missing: string[]; note: string } | undefined {
  const missing = findMissingMetrics(requested, read.rows);
  if (missing.length === 0) return undefined;
  return {
    missing,
    note: read.unreadable ? unreadableMetricsNote(missing) : missingMetricsNote(missing),
  };
}

/**
 * Attach `missingMetrics` and its `note` to a result that has no `notes` list.
 * Both keys are set only when something is missing, never as `undefined`.
 */
function withMissing<T extends { missingMetrics?: string[]; note?: string }>(
  result: T,
  requested: readonly string[],
  read: InsightsRead,
): T {
  const gap = missingFrom(requested, read);
  if (gap !== undefined) {
    result.missingMetrics = gap.missing;
    result.note = gap.note;
  }
  return result;
}

// --- Account insights -------------------------------------------------------

export interface AccountInsightsParams {
  /** Resolved IG professional-account id (`ctx.profile.accountId`). */
  accountId?: string;
  /** Defaults to {@link DEFAULT_ACCOUNT_METRICS} when omitted. */
  metrics?: readonly AccountMetric[];
  period?: AccountPeriod;
  metricType?: MetricType;
  /**
   * One {@link ACCOUNT_BREAKDOWNS} dimension; `total_value` only. With no
   * `metrics`, the metrics that support it are requested (CC-INS-31).
   */
  breakdown?: AccountBreakdown;
  /** Range start as a Unix timestamp in **seconds**. */
  since?: number;
  /** Range end as a Unix timestamp in **seconds**. */
  until?: number;
  /** Epoch **milliseconds** "now" for the retention clamp (from the clock). */
  nowMs?: number;
  /**
   * The profile's auth path (`ctx.profile.authPath`), which gates
   * {@link FB_LOGIN_ACCOUNT_METRICS}; an omitted path is treated as Path A.
   */
  authPath?: AuthPath;
}

/** The effective time window applied to an account-insights request. */
export interface AccountInsightsWindow {
  since?: number;
  until?: number;
  /** True when `since` was raised to the 90-day retention floor (CC-INS-3). */
  clamped: boolean;
}

export interface AccountInsightsResult {
  metrics: InsightMetric[];
  window: AccountInsightsWindow;
  /** Human-readable flags (e.g. a retention clamp) surfaced to the model. */
  notes: string[];
  paging?: GraphPaging;
  /** Requested metrics with no row in `metrics`; present only when non-empty. */
  missingMetrics?: string[];
}

export async function getAccountInsights(
  req: IgRequestFn,
  params: AccountInsightsParams,
): Promise<AccountInsightsResult> {
  const accountId = requireAccountId(params.accountId);
  // Equivalent-mutant note: `??` and `||` are indistinguishable at every one of
  // the five param `??` sites in this module — this one, `period`/`metric_type`
  // below, and the metric defaults in {@link getMediaInsights} and
  // {@link getAudienceDemographics}. The two operators differ only on falsy
  // non-nullish operands, and no such value reaches any of these expressions:
  // the caller's value has been through the tool layer's schema, so it is an
  // array or a member of a string union that does not contain `''`. (The four
  // `res.data ?? []` fallbacks this note used to cover are gone: a wire `data`
  // is now judged by {@link readInsightsBody}, where a `data: ''` is exactly
  // what separates "absent" from "unreadable".)
  //
  // `??` stays because the rule meant everywhere here is "only an ABSENT value
  // falls back"; an empty array is truthy, so `||` would swallow nothing here
  // that `??` keeps. Do not contort a test into 'killing' any of them.
  const metricType = params.metricType ?? 'total_value';
  const breakdown = params.breakdown;
  // CC-INS-31: Graph applies a breakdown to `total_value` only; a time series
  // omits it. Refused rather than sent and silently ignored.
  if (breakdown !== undefined && metricType === 'time_series') {
    throw new InstagramError(
      `breakdown ${breakdown} works only with metric_type total_value; a time_series result carries no breakdown.`,
      { kind: 'validation' },
    );
  }
  const metrics = uniqueMetrics(
    params.metrics ??
      (breakdown !== undefined
        ? ACCOUNT_BREAKDOWN_METRICS[breakdown]
        : metricType === 'time_series'
          ? DEFAULT_TIME_SERIES_METRICS
          : DEFAULT_ACCOUNT_METRICS),
  );
  if (breakdown !== undefined) {
    validateBreakdownMetrics(metrics, breakdown, ACCOUNT_BREAKDOWN_METRICS[breakdown]);
  }
  // CC-INS-25 / CC-INS-45: a metric Meta does not serve with this metric_type or
  // on this auth path fails the whole request, so it is refused first.
  validateAccountMetricType(metrics, metricType);
  validateAccountMetricsForPath(metrics, params.authPath);
  // CC-INS-45: `viewers` alone is kept for longer; one other metric in the
  // request brings the common window back.
  const retentionDays = metrics.every((m) => m === 'viewers')
    ? VIEWERS_RETENTION_DAYS
    : RETENTION_DAYS;
  const notes: string[] = [];

  let since = params.since;
  const until = params.until;
  let clamped = false;

  // CC-INS-26: a window that ends before it starts holds nothing. It is
  // refused before the call, not spent on Graph and answered with an empty
  // result that reads like an account with no activity. Equal bounds are a
  // valid one-instant window (Meta's range is inclusive).
  if (since !== undefined && until !== undefined && since > until) {
    throw new InstagramError(
      `\`since\` (${since}) is after \`until\` (${until}); the insights window must start before it ends.`,
      { kind: 'validation' },
    );
  }

  // CC-INS-3: 90-day retention. Refuse a window entirely in the past; clamp a
  // window that only partially reaches back before the floor.
  //
  // This arm used to carry an equivalent-mutant note claiming that dropping it
  // is unobservable, because `Math.floor(undefined / 1000)` is `NaN` and every
  // `<` against `NaN` is false. Measured 2026-09-23: that reasoning describes a
  // program TypeScript will not build. `params.nowMs` is `number | undefined`,
  // so deleting the check is not an edit the compiler lets through — it is
  // `error TS18048: 'params.nowMs' is possibly 'undefined'`, and the mutant it
  // excuses was never stageable in the first place (CC-PROC-192).
  //
  // The stageable neighbour is the arm dropped together with a `?? Date.now()`
  // default, and that one is a real behaviour change: a caller who supplies no
  // clock would have its window judged against the machine's wall clock, which
  // is exactly the rule this arm exists to refuse. Held by "a clock-less call
  // runs no retention logic at all, whatever the epochs say" rather than argued
  // about. The rule itself is unchanged: leaning on NaN comparison semantics to
  // switch a validation off is a booby trap, because the first branch added here
  // that uses `>=`, `!==` or `isNaN` would start firing on every clock-less call.
  if (params.nowMs !== undefined && (since !== undefined || until !== undefined)) {
    // `Math.floor` is load-bearing: `nowMs` is wall-clock milliseconds, so a
    // plain division yields a fractional epoch that would be clamped INTO
    // `window.since` and serialised into the query string as `1699...5`.
    const floor = Math.floor(params.nowMs / 1000) - retentionDays * 24 * 60 * 60;
    // The END of the window decides whether anything is left to fetch: if
    // `until` is already older than the floor, the range holds no retained data
    // whatever `since` says — including the `since`-less "everything up to
    // <date>" shape, which Graph would answer with a silent empty result.
    if (until !== undefined && until < floor) {
      throw new InstagramError(
        `Requested insights window is entirely outside the ${retentionDays}-day retention limit. ${retentionDays === RETENTION_DAYS ? 'Account metrics are' : 'viewers is'} only available for the last ${retentionDays} days.`,
        { kind: 'validation' },
      );
    }
    if (since !== undefined && since < floor) {
      since = floor;
      clamped = true;
      notes.push(
        `\`since\` was clamped to the ${retentionDays}-day retention floor; data older than that is not retained by Meta.`,
      );
    }
  }

  const opts: IgRequestOptions = {
    method: 'GET',
    path: `/${encodeURIComponent(accountId)}/insights`,
    params: {
      metric: metrics.join(','),
      period: params.period ?? 'day',
      metric_type: metricType,
      ...(breakdown === undefined ? {} : { breakdown }),
      since,
      until,
    },
  };
  const read = readInsightsBody(await req<unknown>(opts));
  const result: AccountInsightsResult = {
    metrics: read.rows,
    window: { since, until, clamped },
    notes,
    paging: sanitizePaging(read.paging) as GraphPaging | undefined,
  };
  const gap = missingFrom(metrics, read);
  if (gap !== undefined) {
    result.missingMetrics = gap.missing;
    notes.push(gap.note);
  }
  return result;
}

// --- Media insights ---------------------------------------------------------

export interface MediaInsightsParams {
  mediaId: string;
  /**
   * When omitted, the {@link MEDIA_METRIC_MATRIX} row for `mediaProductType` is
   * requested if that type is recognised, and {@link DEFAULT_MEDIA_METRICS}
   * otherwise (CC-INS-14).
   */
  metrics?: readonly MediaMetric[];
  /**
   * Optional hint (e.g. `FEED` / `REELS` / `STORY`) enabling the CC-INS-2
   * client-side metric-matrix check before the call is spent.
   */
  mediaProductType?: string;
  /**
   * One {@link MEDIA_BREAKDOWNS} dimension. With no `metrics`, the one metric
   * that supports it is requested (CC-INS-31).
   */
  breakdown?: MediaBreakdown;
  /**
   * Auth path of the reading profile. Only `fb-login` may request the
   * {@link FB_LOGIN_MEDIA_METRICS}; an omitted path is treated as Path A.
   */
  authPath?: AuthPath;
}

export interface MediaInsightsResult {
  mediaId: string;
  metrics: InsightMetric[];
  /** Requested metrics with no row in `metrics`; present only when non-empty. */
  missingMetrics?: string[];
  /** {@link missingMetricsNote} for `missingMetrics`; present with it. */
  note?: string;
}

export async function getMediaInsights(
  req: IgRequestFn,
  params: MediaInsightsParams,
): Promise<MediaInsightsResult> {
  // CC-INS-14: the default is the set valid for THIS product type. Defaulting to
  // the feed set for everything made `getMediaInsights({ mediaProductType:
  // 'STORY' })` with no `metrics` throw a client-side validation error every
  // time, because the feed set carries `likes`, `comments` and `saved` and the
  // STORY row does not — the tool description tells the caller that naming the
  // product type buys an early refusal of INVALID combinations, not a refusal of
  // the combination the api layer itself chose. A recognised type takes its own
  // row; an unrecognised or unstated one (CC-DATA-6 open vocabulary) falls
  // through to the feed set exactly as before, and the FEED/REELS rows are
  // element-for-element identical to it, so STORY is the only behaviour change.
  //
  // The default comes from MEDIA_DEFAULT_METRICS_BY_TYPE, not from the validity
  // matrix: the matrix also holds the opt-in metrics added 2026-10-28, and a
  // default that grew with it would start failing on reels never shared to
  // Facebook (`crossposted_views`) or on Path A (`total_*`).
  const breakdown = params.breakdown;
  const metrics = uniqueMetrics(
    params.metrics ??
      (breakdown !== undefined
        ? MEDIA_BREAKDOWN_METRICS[breakdown]
        : (MEDIA_DEFAULT_METRICS_BY_TYPE[params.mediaProductType?.toUpperCase() ?? ''] ??
          DEFAULT_MEDIA_METRICS)),
  );
  validateMediaMetrics(metrics, params.mediaProductType);
  validateMediaMetricsForPath(metrics, params.authPath);
  if (breakdown !== undefined) {
    validateBreakdownMetrics(metrics, breakdown, MEDIA_BREAKDOWN_METRICS[breakdown]);
  }
  const read = readInsightsBody(
    await req<unknown>({
      method: 'GET',
      path: `/${encodeURIComponent(params.mediaId)}/insights`,
      params: { metric: metrics.join(','), ...(breakdown === undefined ? {} : { breakdown }) },
    }),
  );
  return withMissing<MediaInsightsResult>(
    { mediaId: params.mediaId, metrics: read.rows },
    metrics,
    read,
  );
}

// --- Audience demographics --------------------------------------------------

export interface AudienceDemographicsParams {
  accountId?: string;
  /** Defaults to `['follower_demographics']` when omitted. */
  metrics?: readonly DemographicMetric[];
  breakdown: DemographicBreakdown;
  /** Required unless `follower_demographics_percentage` is requested (CC-INS-46). */
  timeframe?: DemographicTimeframe | undefined;
  /**
   * The profile's auth path, for `follower_demographics_percentage`; an omitted
   * path is treated as Path A.
   */
  authPath?: AuthPath;
}

export interface AudienceDemographicsResult {
  metrics: InsightMetric[];
  breakdown: DemographicBreakdown;
  /** The requested timeframe; absent for `follower_demographics_percentage`. */
  timeframe?: DemographicTimeframe;
  /** Requested metrics with no row in `metrics`; present only when non-empty. */
  missingMetrics?: string[];
  /** {@link missingMetricsNote} for `missingMetrics`; present with it. */
  note?: string;
}

export async function getAudienceDemographics(
  req: IgRequestFn,
  params: AudienceDemographicsParams,
): Promise<AudienceDemographicsResult> {
  const accountId = requireAccountId(params.accountId);
  const metrics = uniqueMetrics(params.metrics ?? (['follower_demographics'] as const));
  const { breakdown, timeframe } = params;
  validateDemographicRequest(metrics, breakdown, timeframe, params.authPath);
  const window = timeframe === undefined ? {} : { timeframe };
  const read = readInsightsBody(
    await req<unknown>({
      method: 'GET',
      path: `/${encodeURIComponent(accountId)}/insights`,
      params: {
        metric: metrics.join(','),
        // CC-INS-27: Meta's reference marks `period` required and lists
        // `lifetime` as the only period of every demographics metric.
        period: 'lifetime',
        metric_type: 'total_value',
        breakdown,
        ...window,
      },
    }),
  );
  return withMissing<AudienceDemographicsResult>(
    { metrics: read.rows, breakdown, ...window },
    metrics,
    read,
  );
}

// --- Online followers -------------------------------------------------------

export interface OnlineFollowersParams {
  accountId?: string;
}

export interface OnlineFollowersResult {
  metrics: InsightMetric[];
  /** `['online_followers']` when Graph returned no row for it; else absent. */
  missingMetrics?: string[];
  /** {@link missingMetricsNote} for `missingMetrics`; present with it. */
  note?: string;
}

export async function getOnlineFollowers(
  req: IgRequestFn,
  params: OnlineFollowersParams,
): Promise<OnlineFollowersResult> {
  const accountId = requireAccountId(params.accountId);
  const read = readInsightsBody(
    await req<unknown>({
      method: 'GET',
      path: `/${encodeURIComponent(accountId)}/insights`,
      params: { metric: 'online_followers', period: 'lifetime' },
    }),
  );
  return withMissing<OnlineFollowersResult>({ metrics: read.rows }, ['online_followers'], read);
}
