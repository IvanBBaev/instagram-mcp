/**
 * The read-only lane of `scripts/live-probe.mjs`, run end to end against a
 * stubbed Graph API.
 *
 * `live-probe-plan.test.ts` reads the plan and never sends a request, so until
 * this file the first execution of any probe was the one against a live account
 * — where a mistake in the script costs a session with a real token, and where a
 * call that asks for the wrong thing records a refusal that says nothing about
 * Meta. The script runs here as a child process with
 * `test/helpers/entry-preload.ts` in place of the network, once per auth path.
 *
 * `NODE_V8_COVERAGE` is empty for the child, for the reason given in the header
 * of `live-probe-plan.test.ts` (CC-PROC-136).
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  ACCOUNT_METRICS,
  FB_LOGIN_ACCOUNT_METRICS,
  FB_LOGIN_MEDIA_METRICS,
  TIME_SERIES_ONLY_ACCOUNT_METRICS,
} from '../../src/api/insights-catalogue.js';
import { configHomeEnv } from '../helpers/config-home.js';
import type { StubRoute } from '../helpers/entry-preload.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PRELOAD = pathToFileURL(join(HERE, '..', 'helpers', 'entry-preload.js')).href;

/** The nearest ancestor directory holding a `package.json`. */
function findRepoRoot(): string {
  let dir = HERE;
  while (!existsSync(join(dir, 'package.json'))) {
    const parent = dirname(dir);
    assert.notEqual(parent, dir, 'could not locate repo root');
    dir = parent;
  }
  return dir;
}

const REPO_ROOT = findRepoRoot();
const SANDBOX = mkdtempSync(join(tmpdir(), 'live-probe-run-'));
after(() => {
  rmSync(SANDBOX, { recursive: true, force: true });
});

const ACCOUNT = '17841400000000001';
const REEL = '18000000000000001';
const SECOND = '18000000000000002';
const THIRD = '18000000000000003';
const STORY = '18000000000000009';

/** Unix seconds of the three posts, newest first. */
const T1 = Date.parse('2026-12-20T10:00:00Z') / 1000;
const T2 = T1 - 86_400;
const T3 = T2 - 86_400;

const iso = (sec: number): string => new Date(sec * 1000).toISOString().replace('.000Z', '+0000');
const post = (id: string, sec: number, type = 'FEED'): Record<string, unknown> => ({
  id,
  timestamp: iso(sec),
  media_type: type === 'REELS' ? 'VIDEO' : 'IMAGE',
  media_product_type: type,
});
const list = (...data: unknown[]): StubRoute['body'] => ({ data });
const page = (item: unknown, cursor: string): StubRoute['body'] => ({
  data: [item],
  paging: { cursors: { before: cursor, after: cursor }, next: 'https://graph.example/next' },
});
const metric = (name: string): Record<string, unknown> => ({
  name,
  period: 'day',
  total_value: { value: 1 },
});
const refusal = (message: string): Pick<StubRoute, 'status' | 'body'> => ({
  status: 400,
  body: { error: { message, type: 'OAuthException', code: 100 } },
});

/**
 * A Graph that serves the documented answers. `since` is inclusive and `until`
 * exclusive here — an arbitrary choice, so the probe has a difference to find.
 */
const ROUTES: StubRoute[] = [
  // --- since / until on the second post's own second, then the two-post range
  { match: `since=${T2 - 1}&until=${T2 + 1}`, body: list(post(SECOND, T2)) },
  { match: `since=${T2}&until=${T2 + 1}`, body: list(post(SECOND, T2)) },
  { match: `since=${T2 - 1}&until=${T2}`, body: list() },
  { match: `since=${T3 - 1}&until=${T2 + 1}&after=c1`, body: page(post(THIRD, T3), 'c2') },
  { match: `since=${T3 - 1}&until=${T2 + 1}&after=c2`, body: list() },
  { match: `since=${T3 - 1}&until=${T2 + 1}`, body: page(post(SECOND, T2), 'c1') },
  // --- stories: one live, and an empty page behind its cursor
  { match: `${ACCOUNT}/stories?`, body: page(post(STORY, T1, 'STORY'), 's1') },
  { match: `${STORY}/insights`, body: list(metric('link_clicks'), metric('facebook_views')) },
  // --- insights
  { match: 'metric=viewers%2Ctotal_viewers', ...refusal('(#100) metric[1] is not valid') },
  { match: 'metric=total_viewers', ...refusal('(#100) metric[0] is not valid') },
  {
    match: 'metric=follower_demographics_percentage',
    body: list({
      name: 'follower_demographics_percentage',
      period: 'lifetime',
      total_value: {
        breakdowns: [
          {
            dimension_keys: ['age', 'gender'],
            results: [{ dimension_values: ['25-34', 'F'], value: 12.5 }],
          },
        ],
      },
    }),
  },
  { match: '/insights?', body: list(metric('reach')) },
  // --- media
  {
    match: `${ACCOUNT}/media?`,
    body: list(post(REEL, T1, 'REELS'), post(SECOND, T2), post(THIRD, T3)),
  },
  { match: `/${REEL}?`, body: { id: REEL, total_views_count: 7, media_audio_type: 'ORIGINAL' } },
  // --- account, token and publishing-limit reads
  { match: 'content_publishing_limit', body: list({ quota_usage: 0 }) },
  { match: '', body: { id: ACCOUNT, user_id: ACCOUNT, username: 'example_handle', data: [] } },
];

interface ProbeRecord {
  name: string;
  status: 'PASS' | 'FAIL' | 'SKIP';
  answers: string[];
  reason?: string;
  finding?: string;
  evidence?: unknown;
}

interface Outcome {
  exit: number | null;
  output: string;
  probes: ProbeRecord[];
  /** Every request as `<METHOD> <url>`, percent-decoded. */
  requests: string[];
}

let runs = 0;

/** Run the read lane on one auth path and hand back its report and its requests. */
function runReadLane(authPath: 'ig-login' | 'fb-login', routes: StubRoute[] = ROUTES): Outcome {
  const tag = `${authPath}-${++runs}`;
  const out = join(SANDBOX, `${tag}.json`);
  const log = join(SANDBOX, `${tag}.log`);
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('IG_')) delete env[key];
  const child = spawnSync(
    process.execPath,
    ['--import', PRELOAD, 'scripts/live-probe.mjs', '--only', 'read', '--out', out],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: {
        ...env,
        ...configHomeEnv(SANDBOX),
        NODE_V8_COVERAGE: '',
        IG_ACCESS_TOKEN: 'placeholder-access-token',
        IG_AUTH_PATH: authPath,
        IG_ACCOUNT_ID: ACCOUNT,
        IG_APP_ID: '1234567890',
        IG_APP_SECRET: 'placeholder-app-secret',
        IG_TEST_ROUTES: JSON.stringify(routes),
        IG_TEST_REQUEST_LOG: log,
      },
    },
  );
  const output = `${child.stdout}\n${child.stderr}`;
  assert.ok(existsSync(out), `no report was written:\n${output}`);
  const report = JSON.parse(readFileSync(out, 'utf8')) as { probes: ProbeRecord[] };
  return {
    exit: child.status,
    output,
    probes: report.probes,
    requests: readFileSync(log, 'utf8').trim().split('\n').map(decodeURIComponent),
  };
}

const RUNS = { 'ig-login': runReadLane('ig-login'), 'fb-login': runReadLane('fb-login') } as const;

function probe(outcome: Outcome, name: string): ProbeRecord {
  const found = outcome.probes.find((p) => p.name === name);
  assert.ok(found, `the read lane has no probe "${name}"`);
  return found;
}

/** The values of `param` on every request whose URL contains `where`. */
function sent(outcome: Outcome, where: string, param: string): string[] {
  return outcome.requests
    .filter((line) => line.includes(where))
    .map((line) => new RegExp(`[?&]${param}=([^&]*)`).exec(line)?.[1])
    .filter((value) => value !== undefined);
}

for (const [authPath, outcome] of Object.entries(RUNS)) {
  test(`the read-only probes all run to an answer on ${authPath}`, () => {
    const failed = outcome.probes.filter((p) => p.status === 'FAIL');
    assert.deepEqual(
      failed.map((p) => `${p.name}: ${p.reason ?? ''}`),
      [],
    );
    assert.equal(outcome.exit, 0, outcome.output);
    assert.ok(
      outcome.requests.every((line) => line.startsWith('GET ')),
      'a read-only run sent something other than a GET',
    );
  });

  test(`the vocabulary probe asks ${authPath} only for totals that path can serve`, () => {
    // One name Meta refuses fails the whole call, so asking for a series-only or
    // other-path name would report the entire shipped set as rejected.
    const expected = ACCOUNT_METRICS.filter(
      (m) =>
        !TIME_SERIES_ONLY_ACCOUNT_METRICS.includes(m) &&
        (authPath === 'fb-login' || !FB_LOGIN_ACCOUNT_METRICS.includes(m)),
    ).join(',');
    const asked = outcome.requests.filter((line) => line.includes(`metric=${expected}&`));
    assert.equal(asked.length, 1, `no single call asked for exactly ${expected}`);
    assert.match(asked[0] ?? '', /metric_type=total_value/);
  });
}

test('the story probe leaves out the metrics its auth path cannot serve', () => {
  const source = readFileSync(join(REPO_ROOT, 'scripts', 'live-probe.mjs'), 'utf8');
  // The story lane writes, so it is not run here; what it asks for is built
  // from the same catalogue and has to pass the same filter.
  assert.ok(FB_LOGIN_MEDIA_METRICS.length > 0);
  assert.match(source, /storyMetrics:[^;]*?onPathA && insights\.FB_LOGIN_MEDIA_METRICS\.includes/);
});

test('the script lists the same Path B media fields as src/api/media.ts', () => {
  const listIn = (...file: string[]): string | undefined =>
    /const FB_LOGIN_MEDIA_FIELDS = (\[[^\]]*\])/.exec(
      readFileSync(join(REPO_ROOT, ...file), 'utf8'),
    )?.[1];
  const shipped = listIn('src', 'api', 'media.ts');
  assert.ok(shipped, 'FB_LOGIN_MEDIA_FIELDS was not found in src/api/media.ts');
  assert.equal(listIn('scripts', 'live-probe.mjs'), shipped);
});

test('the read lane sends the calls the open register asks for', () => {
  const outcome = RUNS['fb-login'];
  const metrics = sent(outcome, '/insights?', 'metric');
  for (const names of [
    'reposts',
    'total_views,total_likes,total_comments',
    'crossposted_views,reels_skip_rate,ig_reels_avg_watch_time',
    'link_clicks,facebook_views',
    'viewers,active_follower_count,follower_count',
    'viewers,total_views,profile_views,website_clicks',
    'viewers,total_viewers',
    'follower_demographics_percentage',
  ]) {
    assert.ok(metrics.includes(names), `no insights call asked for ${names}`);
  }
  assert.ok(sent(outcome, '/insights?', 'breakdown').includes('follower_type'));
  assert.ok(sent(outcome, '/insights?', 'breakdown').includes('age,gender'));
  for (const where of [`/${REEL}?`, `${ACCOUNT}/media?`, `${ACCOUNT}/stories?`]) {
    assert.ok(
      sent(outcome, where, 'fields').some((f) => f.includes('media_audio_type')),
      `the Path B count fields were not asked for on ${where}`,
    );
  }
});

test('a refused group of metrics is asked for again one name at a time', () => {
  const outcome = RUNS['ig-login'];
  const { finding = '' } = probe(outcome, 'insights-viewers-media');
  assert.match(finding, /media metric=viewers,total_viewers: REFUSED/);
  assert.match(finding, /media metric=viewers: accepted/);
  assert.match(finding, /media metric=total_viewers: REFUSED/);
});

test('the time-range probe tells which bound is inclusive and whether a cursor keeps the range', () => {
  const { finding = '' } = probe(RUNS['ig-login'], 'media-time-range');
  assert.match(finding, /since is INCLUSIVE, until is EXCLUSIVE/);
  assert.match(finding, /the range HOLDS across the cursor/);

  // A Graph that ignores `since` / `until` answers every call with the newest
  // post. That has to read as "no answer", never as "inclusive".
  const ignoring = runReadLane(
    'ig-login',
    ROUTES.filter((route) => !route.match.startsWith('since=')),
  );
  const ignored = probe(ignoring, 'media-time-range').finding ?? '';
  assert.match(ignored, /INCONCLUSIVE/);
  assert.match(ignored, /does NOT hold across the cursor/);
});

test('the report keeps the names and the breakdown shape a finding is transcribed from', () => {
  const outcome = RUNS['fb-login'];
  const demographics = probe(outcome, 'insights-demographics-percentage');
  assert.match(demographics.finding ?? '', /dimension_keys \["age","gender"\]/);
  const evidence = JSON.stringify(demographics.evidence);
  assert.match(evidence, /"dimension_keys":\["age","gender"\]/);
  assert.match(evidence, /"dimension_values":\["25-34","F"\]/);
  assert.match(evidence, /"request":"account breakdown=age,gender metric=/);

  const stories = probe(outcome, 'stories-edge');
  assert.match(stories.finding ?? '', /paging on the first page: cursors, next/);
  assert.ok(!JSON.stringify(outcome.probes).includes(REEL), 'a real media id reached the report');
});

test('a rate limit fails a probe instead of being recorded as a refusal', () => {
  const limited = runReadLane('ig-login', [
    {
      match: 'metric=reposts',
      status: 400,
      body: { error: { message: 'limit reached', type: 'OAuthException', code: 4 } },
    },
    ...ROUTES,
  ]);
  assert.equal(probe(limited, 'insights-refresh-account').status, 'FAIL');
  assert.equal(limited.exit, 1);
});
