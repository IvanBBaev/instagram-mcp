# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- More insights metrics, all opt-in; the default sets are unchanged
  (CC-INS-45). `instagram_get_account_insights` accepts `viewers`,
  `total_views`, `active_follower_count`, `follower_count`, `profile_views` and
  `website_clicks`; `instagram_get_media_insights` accepts `viewers` and
  `total_viewers`.
  - `viewers`, `total_views`, `active_follower_count` and `total_viewers` need
    an `fb-login` profile and are refused before the call on `ig-login`.
  - `metric_type: "time_series"` now also takes `viewers`,
    `active_follower_count` and `follower_count`; `follower_count` is a time
    series only.
  - Account `viewers` requested alone reaches back 200 days instead of 90.
- `instagram_list_media` takes `since` and `until` (Unix seconds), so the posts
  of a period can be read without paging back from the newest one. A range that
  ends before it starts is refused before the call.
- `instagram_get_audience_demographics` accepts
  `follower_demographics_percentage`: each value as an estimated percentage of
  the followers, which Meta recommends over the counts (CC-INS-46). It needs an
  `fb-login` profile, is requested alone and without `timeframe`, and also takes
  `breakdown: "age,gender"`. `timeframe` is now optional in the tool's schema;
  the other two metrics still require it and are refused without it.
- `instagram_post_story` and `instagram_post_reel` take `userTags`: at most 20
  plain handles, listed as `tagged_users` in the preview (CC-PUB-74). A story
  tag takes optional `x` / `y`; a reel tag has none, and one is refused.
- `instagram_post_story` takes `caption`, which Instagram shows on the story
  since 2026-10-20 (CC-PUB-79). It has the limits, preview and warnings of the
  other captions.
- `instagram_post_image`, `instagram_post_reel` and
  `instagram_create_media_container` take `collaborators`: 1–3 plain handles to
  add as collaborators on a feed image, a carousel album or a reel. Instagram
  does not support them on stories. The reel and container tools also take
  `audioName`, the name of the reel's audio (CC-PUB-75).
- `instagram_discover_business` returns `view_count` on another account's reels:
  paid and organic views, plus Facebook views for a crossposted reel
  (CC-DATA-157). Meta gives it for reels only.
- `instagram_list_media`, `instagram_list_stories` and `instagram_get_media`
  return `total_like_count`, `total_comments_count` and `total_views_count` on
  an `fb-login` profile: the counts across every surface, promoted copies of
  the post included (CC-DATA-158). `total_views_count` is for video only.
- MCP 2026-07-28 on stdio, next to 2025-11-25. The stdio connection now goes
  through the SDK's `serveStdio` entry, which picks the protocol era from the
  client's opening message. A 2026-07-28 client (per-request `_meta` envelope,
  optional `server/discover` probe) gets results carrying `resultType`, and
  lists carrying `ttlMs` / `cacheScope` (SDK defaults: `0` and `private`).
  A 2025-11-25 client sees no change. The Streamable HTTP transport stays on
  2025-11-25 and answers a 2026-07-28 `MCP-Protocol-Version` with the SDK's
  400 "Unsupported protocol version".
- D3 write confirmation on 2026-07-28 travels as a multi-round-trip
  `input_required` result instead of a server-initiated `elicitation/create`.
  Round 1 returns the prompt and a sealed `requestState` and writes nothing.
  The client retries with the human's answer, and only an `accept` with
  `confirm: true` performs the write.
  - The state is HMAC-sealed under a per-process key and expires after 120 s.
  - It is bound to the tool, account, arguments and prompt, and is single-use.
  - A tampered, replayed, expired or mismatched state is refused as
    `unavailable`, never taken as consent.
  - A client that declares no form elicitation falls back to the existing
    env-flag gates, as on 2025-11-25.
- `tools/list`, `prompts/list` and `resources/list` order is pinned by tests:
  tools follow the sorted package manifest, prompts and resources their
  static arrays, independent of the order the specs are supplied in.

- `instagram_delete_media` (package `publishing`, Path B only) permanently
  deletes a published post, reel, story or whole carousel album
  (`DELETE /{ig-media-id}` on `graph.facebook.com`). It previews by default and
  is double-gated like `instagram_delete_comment`: `apply: true` plus
  `IG_ALLOW_DESTRUCTIVE=true`. Ad posts and single carousel children cannot be
  deleted. The `fb-login` default login scopes now include
  `instagram_manage_contents`, the permission Meta documents for it; a Path B
  token minted before this change lacks it, and `doctor` reports it missing
  until the next `login`.
- `instagram_token_status` is always registered, whatever `IG_TOOL_PACKAGES`
  and `IG_PACKAGES_DENY` select (architecture-review finding F-19). Denying
  `account`, or an explicit package list without it, no longer removes the one
  in-band report of token expiry; auth-path filtering still applies.
- MCP prompts: `instagram_weekly_report`, `instagram_caption_to_publish`,
  `instagram_comment_triage` and `instagram_discovery_research` — static
  workflow templates over the existing tools, with bounded arguments. Each one
  treats fenced Instagram content as untrusted data, and the writing ones go
  preview-first (`apply: false`, then `apply: true` only after the user
  confirms). A prompt is listed only when every tool it names is exposed under
  the active profile, deny list and auth path.
- MCP resources: `instagram://account/profile`, `instagram://media/recent`,
  `instagram://insights/account` and the static `instagram://reference/metrics`
  glossary (architecture-review finding F-18). The first three read through
  `instagram_get_account`, `instagram_list_media` (`limit: 10`) and
  `instagram_get_account_insights` for the default profile — the same fencing,
  redaction and auth-path guard as the tool — and each is listed only when its
  backing tool is exposed.
- Image alt text: `instagram_create_media_container` takes `altText` (sent as
  `alt_text`, image containers only) and `instagram_post_image` takes
  `altTexts`, one entry per image in order — each lands on its own image or
  carousel child, never on the album. At most 1000 characters each; the
  preview shows them.
- AI-generated label: `instagram_create_media_container`, `instagram_post_image`,
  `instagram_post_reel` and `instagram_post_story` take `isAiGenerated` (sent as
  `is_ai_generated`, shown in the preview). A carousel carries it on the album
  only; a container marked `isCarouselItem` refuses it, as Instagram does.
- Trial reels: `instagram_post_reel` and a `REELS` `instagram_create_media_container`
  take `trialGraduation` — `MANUAL` (graduate it from the app) or
  `SS_PERFORMANCE` (graduate automatically if it performs well), sent as
  `trial_params`. Any other container kind refuses it; the preview names it.
- Comment replies: `instagram_list_comment_replies` pages through one comment's
  replies (`GET /{comment-id}/replies`, `limit`/`after`/`fetchAll`), so a thread
  marked `repliesTruncated: true` (CC-COM-15) can be read past its inline first
  page. Text and usernames are fenced; id-less replies are counted, not failed.
- Mentions: `instagram_get_mentioned_media` and `instagram_get_mentioned_comment`
  look up a post or comment that @mentions the account, by its id (the
  `mentioned_media` / `mentioned_comment` fields; Instagram has no listing, so
  the id comes from a mention webhook or a link). Path B (`fb-login`) only;
  story mentions are not supported. Captions, usernames and comment text are
  fenced.
- Icon: the server advertises a 128x128 PNG icon in `serverInfo.icons` on
  `initialize`, embedded as a `data:` URI so no URL is fetched. `server.json`
  lists the same icon at its GitHub Pages URL, and the MCPB bundle ships it as
  `icon.png` (`icon` / `icons` in `manifest.json`). Server-level only; tools
  carry no icons.
- Hashtag budget: `instagram_list_recently_searched_hashtags` reads Meta's own
  record of the 30-unique-hashtags-per-7-days budget
  (`GET /{ig-id}/recently_searched_hashtags`) and returns the hashtags,
  `uniqueHashtagsUsed` and `remaining`. Unlike the advisory local counter it
  survives restarts and counts every process on the account. Path B
  (`fb-login`) only, in the dark `discovery` package; names are fenced.
- Media fields on Path B: on an `fb-login` profile `instagram_list_media`,
  `instagram_list_stories` and `instagram_get_media` also request
  `reposts_count`, `saved_count`, `shares_count` and `media_audio_type`, and
  publish them as optional output fields. An `ig-login` profile never requests
  them, so Path A reads are unchanged. A count that is not a non-negative safe
  integer, or an audio type that is not a plain vocabulary token, is dropped
  rather than failing the read. Graph behaviour on each edge is *[verify]*.
- Insights refresh (additive): `instagram_get_media_insights` accepts
  `reposts`, `facebook_views`, `follows`, `profile_visits`, `profile_activity`
  (feed and story), `crossposted_views`, `reels_skip_rate`,
  `ig_reels_avg_watch_time` and `ig_reels_video_view_total_time` (reels),
  story `link_clicks`, and `total_views`, `total_likes` and `total_comments`
  (Facebook Login only: refused on an `ig-login` profile before the call).
  `instagram_get_account_insights` accepts `reposts`. Both tools take an
  optional `breakdown` (account: `media_product_type`, `follow_type`,
  `contact_button_type`, `total_value` only; media: `action_type` for
  `profile_activity`, `story_navigation_action_type` for `navigation`); a
  metric the breakdown does not support is refused before the call, and with
  no `metrics` the breakdown's own metrics are requested. Every new metric is
  opt-in, so the defaults are unchanged, and no accepted value was removed
  (CC-INS-31). Path A support of `link_clicks`, `facebook_views` and
  `crossposted_views` is *[verify]*.
- `login --hide-fb-login` (Path A only) adds Meta's `enable_fb_login=false`
  to the Instagram authorize URL, so the login page does not offer
  "Log in with Facebook". Meta re-added the parameter on 2026-02-06. Without
  the flag the URL is unchanged. With `--path fb` the flag is refused (exit 2).
- Claude directory listing readiness. `docs/privacy.md` is the project's
  privacy policy: what the server handles, where it sends it (Meta's Graph API
  hosts only), what it stores locally and how to delete it. `manifest.json`
  links it in `privacy_policies`, and the plugin folder gains the README the
  directory requires, with a Privacy Policy section. Tests now also require
  every tool to carry a unique, non-empty `title`.
- Workflow skills over the MCP Skills extension (`io.modelcontextprotocol/skills`,
  SEP-2640). The four prompt workflows also ship as Agent Skills in `skills/`
  (weekly report, caption to publish, comment triage, discovery research), so a
  skills-aware client can find them with `skills/list` and `skills/get` and
  read them as `skill://<name>/SKILL.md` resources. A skill is served only when
  every tool it names is exposed, the same gate the prompts use. Built on the
  SDK's `SkillsExtension`, whose wiring is still experimental in the SDK.
- `instagram_get_accounts_overview` (package `account`, read-only): one report
  across the configured account profiles, with each profile's handle and
  follower / following / media counts plus totals. Cross-account reads are
  opt-in through the new `IG_FANOUT_PROFILES` (`*` for every profile, or a
  comma-separated list of profile names); a name that matches no configured
  profile refuses the start. Each profile is read through its own context,
  token and write gates, one at a time, and a failing profile is reported in
  its row without failing the others. Unset, the tool reports only the
  selected profile and says how to opt in.
- A 1024x1024 listing icon for the Claude Code plugin
  (`plugins/instagram-mcp-ai/.claude-plugin/icon.png`), which Anthropic's plugin
  directory requires. `claude plugin validate --strict` now reports no directory
  warnings.

### Changed

- The `instagram_get_hashtag_media` description announces Meta's change of
  2027-02-16: `top_media` then returns at most 200 results in a new order, with
  reels (CC-DATA-159).
- Carousels accept up to 20 items, up from 10 (CC-PUB-6). Meta's IG User
  `/media` reference and content-publishing guide both document 20 (re-read
  2026-11-20). `instagram_create_media_container` takes 2–20 `children`, and
  `instagram_post_image` takes up to 20 `imageUrls` and `altTexts`. The lower
  bound stays at 2. Calls that were valid before are still valid.
- Tool calls read the active profile through the credential provider, the
  same way the request seam reads its token. After a token rotation inside the
  running server, `instagram_token_status` reports the new token's recorded
  expiry instead of the one loaded at start-up. The composition root now hands
  the secret registry, the per-host semaphores and the hashtag-search ledger to
  every tool context explicitly (same instances as before).

- A throttle whose `Retry-After` is past the 60 s cap now fails fast with an
  estimate ("retry in ~N min", or "~N h" past two hours) instead of waiting
  only the capped 60 s and failing again (CC-RATE-3).
- Throttle codes 4, 17, 32 and 613 are no longer retried automatically; a BUC
  throttle (80002) and a plain 429 still are.
- A call queued behind `IG_MAX_CONCURRENT` for longer than
  `max(IG_TIMEOUT_MS, 30 s)` fails with "server busy" and is never sent
  (CC-RATE-6).
- Comment writes (`instagram_reply_to_comment`, `instagram_create_comment`) show the text they will
  post as `details.message` (flattened excerpt plus length) in the preview and
  the confirm prompt.
- Insights tools request a metric named twice in `metrics` only once (CC-INS-30).
- **Breaking:** `userTags` takes at most 20 tags, and each username must be a
  plain Instagram handle (CC-PUB-61). A call that passed more tags, or a name
  that is not a handle, is now refused before any request; this narrows an
  input, which [docs/stability.md](docs/stability.md) §1 classes as major.
- An empty `NO_COLOR=` no longer turns off `doctor` colours; only a non-empty
  value does, per no-color.org (CC-PROC-215).
- MCP TypeScript SDK bumped to 2.6 (`@modelcontextprotocol/server` 2.6.0,
  `node` 2.1.3). Tool listings and results are unchanged. A protocol request
  with invalid parameters, such as `prompts/get` without a string `name`, is
  now answered with `-32602` instead of `-32603`, as `tools/call` already was.
- The SDK is now held to the minor a release was tested with (`server` `~2.6.0`,
  `node` exactly `2.1.3`), so an `npx` install cannot pick up a later SDK that
  removes an experimental API this server uses (CC-CFG-97).
- Internal, contracts only: the 3.0 ports are frozen (`CredentialProvider`,
  `WriteJournal`, `ProfileDirectory`, injectable `SemaphoreRegistry`,
  `HashtagBudgetLedger` and `SecretRegistry`) and `ToolContext` gains six
  optional seams. Nothing is wired yet; behaviour is unchanged.
- Internal: the write gate journals through the `WriteJournal` port
  (`ctx.journal`, default: the JSONL file, now exported as `fileJournal`) and
  records `ctx.identity` when an embedder sets one. Without either, the journal
  line is byte-identical to before.
- Internal: the hashtag budget, the HTTP semaphores and the secret registry
  are now default implementations of their ports (`sharedHashtagBudget`,
  `sharedSemaphores`, `processSecrets`); a context that carries its own
  `hashtagBudget` counts there, and the HTTP seam takes injected `semaphores`
  and `secrets`. Nothing injects them yet; behaviour is unchanged.
- Internal: profiles load through the `CredentialProvider` port, with the
  env-file provider as the default, and `refresh` writes the new token back
  through it. Each Graph attempt reads the profile's current token, so a token
  stored by the provider takes effect without a restart. The env file, its keys
  and the error messages are unchanged.
- CI only: a change that touches nothing but docs prose (no gate or non-docs
  test reads it) takes a fast lane — `format:check` and the new `test:docs`
  — instead of the OS x Node matrix and the coverage gate; every doubt takes
  the full lane, and one `CI result` check reports either lane. A new
  `test:shard` script runs one slice of the corpus via Node's `--test-shard`;
  coverage stays one unsharded run. The published package is unchanged.
- Internal: `npm test` runs at most four test files at once
  (`--test-concurrency=4`), and `test:shard` forwards the same cap. On a loaded
  machine the default fan-out (CPU count minus one) starved the spawn tests
  into 20 s `spawnSync` timeouts that were not bugs. The published package is
  unchanged.
- Internal: bootstrap no longer writes `process.env`. It copies the client
  environment, loads the env files into that copy (client > config home >
  project `.env`, unchanged) and hands it to the settings, credential, `login`,
  `doctor` and tool loaders. Child processes would now inherit only the client
  environment; nothing spawns one today. On Windows the copy keeps the
  case-insensitive names `process.env` has there, so `ig_access_token` in a
  client config or an env file still reads as `IG_ACCESS_TOKEN`. `NO_COLOR`
  is still read from the real process environment only, so a `NO_COLOR` line
  in an env file does not turn off `doctor` colours.

### Deprecated

- `IG_PORT` is renamed `IG_HTTP_PORT`, grouped with `IG_HTTP_HOST` and
  `IG_HTTP_TOKEN`. `IG_PORT` keeps working under the same 1–65535 validation
  but logs a one-time deprecation warning on stderr at startup; when both are
  set, `IG_HTTP_PORT` wins and the warning says so (CC-CFG-85). 2.0 removes
  `IG_PORT`.
- A profile name with a character outside `[A-Z0-9_]` (for example
  `IG_PROFILE_MY-SHOP_*`, which an env file accepts but a shell `export`
  refuses) still loads, and now logs a one-time startup warning naming it
  (CC-CFG-86). `login --profile` warns the same way for such a name and
  still stores it. 2.0 restricts profile names to `[A-Z0-9_]`.

### Fixed

- `instagram_get_media` warns when Instagram returns a different media ID.
  For albums, the warning distinguishes items read separately using the
  requested ID from items included with the returned media (CC-DATA-77).
- Mention lookups now report an upstream error when Instagram returns a
  different media or comment ID. A missing ID still uses the requested ID.
- `instagram_list_comments` now keeps reply text disclosed only in a duplicate
  top-level comment. The reply stays under its parent and retains any text
  already shown there, including an explicit empty string. If that parent
  copy is also removed, a reply still visible only at the top level keeps
  its text and author there (CC-COM-27).
- `instagram_list_comments` keeps a reply's timestamp and like count when
  only a duplicate copy includes them, including when both copies are nested
  under the same repeated parent. An existing zero count is preserved.
- Business Discovery now respects the requested media limit even when Instagram
  sends extra posts. A profile-only request returns no posts. When the result
  ends within a page, the tool reports truncation and withholds the cursor
  that would skip the remaining posts.
- Comment threads and mention lookups now omit invalid like and comment
  counts. An overflowing count no longer hides the moderation status,
  replies or other usable fields.
- Media pages, stories and individual posts now omit negative, fractional or
  imprecise like and comment counts. A count that overflows no longer prevents
  the rest of the page from being read.
- Paginated reads now mark a list of links in `paging.next` as incomplete
  when there is no separate cursor. They no longer combine those links into
  a cursor or use it to request another page.
- Insights now count breakdown rows with missing or extra dimension labels
  in `omittedTotalValues`. Complete rows remain available in the same order.
- Insights also count a malformed `dimension_keys` list as one omitted
  breakdown. Valid totals and other breakdowns remain available.
- Business Discovery and hashtag media now omit negative, fractional or
  imprecise counts. An overflowing count no longer fails the whole result.
- Insights tools now omit non-string interval end times while keeping the
  measurements. A numeric timestamp could place a value in the wrong period.
- Comment and reply reads now keep the author from `from.username` when
  the top-level `username` is malformed. A valid direct handle still wins.
- Comment reads now set `repliesTruncated` only when the inline replies
  have another page. An unrelated field with that name could mark a
  complete thread as incomplete or make a reply fail output validation.
- The weekly-report prompt states the period as real Unix seconds and dates.
  It used to ask for them without saying what time it is, so the model had to
  guess. The weekly-report skill tells the model not to guess (CC-INS-47).
- The weekly report now requests media for the same dates as account insights
  and follows pages up to the server item cap. Both the prompt and the skill
  flag partial rankings when the listing is cut short or posts lack IDs.
- `instagram_get_account` and `instagram_get_accounts_overview` omit invalid
  follower, following and media counts. Negative, fractional or imprecise
  numbers no longer distort totals or cause a profile read to fail.
- `instagram_get_media` now reports only the carousel omissions it detects.
  Unrelated `note` and `omittedWithoutId` fields in an Instagram response
  can no longer introduce false warnings or cause a media read to fail.
- `instagram_list_comments` keeps a top-level reply when its inline copy
  would disappear with a parent that has no ID. Empty IDs no longer
  count as duplicates or hide omissions (CC-COM-16, CC-COM-27).
- `instagram_list_comments` keeps the author of an inline reply when
  overlapping pages repeat the reply without its username (CC-COM-27).
- A status response naming a different container stops a new or resumed
  post before publishing. The status tool still shows the returned ID.
- `instagram_get_comment` warns when a refresh returns a different comment
  ID. Any hidden state applies to the returned comment. The warning appears
  alongside the count of replies omitted for missing IDs.
- A non-boolean `success` flag on a comment moderation request now reports an
  uncertain outcome. Check the current moderation state before repeating the
  action. The write journal no longer records such responses as completed.
- `instagram_search_hashtag` now counts IDs that `instagram_get_hashtag_media`
  cannot accept in `omittedWithoutId` and keeps the remaining matches usable.
- Publishing and comment previews now warn when they differ from what is sent:
  invisible or text-direction characters, text that looks like an access token,
  and a user name or password in a media URL. The applied result repeats the
  warning. Emoji built from several characters are no longer broken up in the
  preview (CC-PUB-78).
- A caption with more than 5 hashtags now draws a warning in the preview and the
  result. Instagram has allowed up to 5 per post since December 2025; the server
  mentioned only the 30 in Meta's API reference, which is still where it
  refuses. The caption prompt and skill ask for at most 5 (CC-PUB-77).
- Publishing errors no longer read as a dead token. Meta marks them
  `OAuthException`, so an unsupported video or image format, a media URL it
  cannot fetch, a wrong aspect ratio, an oversized image or a long caption came
  back as `auth`; they are now `validation`. A failed or timed-out upload on
  Meta's side and a restricted Instagram account are now `upstream`
  (CC-PUB-76).
- On Windows, saving credentials while another `login` or `refresh` was just
  finishing could fail with `EPERM` and lose the new token. The writer now
  waits its turn, as on other platforms (CC-CFG-94).
- Two credential saves at the same moment in one server no longer lose one
  profile's new token: a save could take the other's lock for an abandoned one
  while it was still being taken or released (CC-CFG-95).
- `login` refuses a `--profile` without a name, as `--profile "$SHOP"` gives
  when `SHOP` is unset. It used to store the new token over the `default`
  profile's (CC-CFG-96).
- The `instagram_get_media_insights` description says that `likes`, `comments`,
  `views` and `total_interactions` leave ads out while account-level `views`
  and `total_interactions` include them, that `total_*` include ads, and that
  Meta stores media metrics for up to 2 years (CC-INS-44).
- `instagram_token_status` and `doctor` show when a Path B permission covers
  only the assets chosen at login. Such a token lists the same scopes as an
  unrestricted one; `token_status` now adds `limitedScopes` and `doctor` prints
  a line per limited scope (CC-AUTH-86).
- `login --scopes` takes a space-separated list as well as a comma-separated
  one, as Meta's `scope` parameter does. A spaced list was read as one scope
  name, which `--path ig` refused (CC-CFG-93).
- `instagram_token_status` and `doctor` say why Meta considers a Path B token
  invalid. `token_status` publishes the error `debug_token` reports as
  `tokenError` and its `warning` now says to run `login`, where an invalid token
  used to carry no warning; `doctor` prints the code, subcode and message
  (CC-AUTH-85).
- `instagram_get_account_insights` now says Meta does not return
  `follows_and_unfollows` for an account with fewer than 100 followers
  (CC-INS-43).
- `instagram_post_image` now says Instagram crops every carousel image to
  match the first one, 1:1 by default (CC-PUB-73).
- `instagram_get_account_insights` no longer says `profile_views` has ceased
  to exist: Meta still serves it and `website_clicks` as totals, and this
  server does not offer them (CC-INS-42).
- `instagram_post_reel` and `instagram_post_story` now state the video
  durations and sizes Meta takes on `videoUrl`: a reel of 3 seconds to 15
  minutes and at most 300 MB, a story video of 3 to 60 seconds and at most
  100 MB (CC-PUB-72).
- `instagram_create_media_container` and `instagram_get_publishing_limit` now
  say an account can create at most 400 containers in a rolling 24 hours,
  published or not, a cap the publishing quota does not report (CC-PUB-71).
- `instagram_create_media_container` now refuses `isCarouselItem` together
  with a `mediaType`, `children` on anything but a `CAROUSEL` album, and a
  `CAROUSEL` album without `children`, before any write: Meta's field table
  rules all three out (CC-PUB-70).
- `instagram_create_media_container` now refuses `coverUrl` on anything but a
  `REELS` container, and says Instagram ignores `thumbOffset` on a reel that
  has a `coverUrl` (CC-PUB-69).
- `instagram_create_media_container` now refuses `caption` and `locationId`
  on a carousel child (`isCarouselItem: true`), which Meta does not support
  there; they belong on the album container (CC-PUB-68).
- `instagram_get_media_insights` now says the story `replies` metric is 0 for
  a story created by a user in Europe or Japan and never counts replies from
  users there, so it can read lower than the replies a story got (CC-INS-41).
- `instagram_get_audience_demographics` now says that for
  `engaged_audience_demographics` Meta defines `this_month` as the last 30
  days and `this_week` as the last 7 days, not calendar periods, and returns
  no data below 100 engagements in the timeframe (CC-INS-40).
- `instagram_get_account_insights` now accepts `total_interactions` with
  `breakdown: "follow_type"`, which Meta's metrics table lists and the server
  used to refuse before the call; with no `metrics`, that breakdown now asks
  for it too. The description adds that its breakdown values can sum to less
  than the total (CC-INS-39).
- `instagram_get_media_insights` now says Meta marks `link_clicks` and
  `reposts` as not available with Instagram Login; they are still sent as
  asked on an `ig-login` profile (CC-INS-38).
- `instagram_get_media_insights` now says `facebook_views` errors for media
  not shared to Facebook, as `crossposted_views` does (CC-INS-37).
- `login --path ig` now refuses the Instagram Login scope names Meta
  retired on 2025-01-27 (`business_basic` and its three siblings) and names
  the replacement for each (CC-CFG-92).
- `login --path ig` now refuses a `--scopes` set without
  `instagram_business_basic` before the consent screen: Meta issues and
  refreshes the long-lived token only for a login that granted it
  (CC-CFG-91).
- `instagram_get_account` now says its `id` is the id Instagram returned,
  which on Path A Meta documents as the app-scoped user ID, not necessarily
  the professional-account `user_id` that `login` stores as `IG_ACCOUNT_ID`
  and webhooks carry (CC-AUTH-84).
- `refresh` now refuses, before anything is sent, a token whose recorded
  expiry has passed (Meta refreshes only an unexpired long-lived token; run
  `login`), and on Path A a token recorded as less than 24 hours old, naming
  the first instant a refresh can succeed. A bare hand-set record is not
  acted on (CC-AUTH-82, CC-AUTH-83).
- `instagram_search_hashtag` now says Meta answers a query including a
  hashtag it deems sensitive or offensive with a generic error, which no retry
  of the same hashtag changes (CC-DATA-155).
- `instagram_list_media`, `instagram_list_stories` and `instagram_get_media`
  now say Meta serves `reposts_count`, `saved_count` and `shares_count` only
  on feed posts and reels, never on a story, `saved_count` only to the media's
  owner or an accepted collaborator, and `media_audio_type` only on video
  (CC-DATA-154).
- `instagram_list_media` now says Meta's media edge returns at most the
  10,000 most recently created media, so older posts cannot be listed
  (CC-DATA-153).
- `instagram_get_media` now says Meta serves a live video only while it is
  being broadcast and never serves media owned by a personal account
  (CC-DATA-152).
- `instagram_list_media`, `instagram_list_stories`, `instagram_get_media`,
  `instagram_get_hashtag_media` and `instagram_discover_business` now say Meta
  leaves the `@` out of mentions in a caption unless the token's user can
  perform admin-equivalent tasks on the Page of the account that wrote it, so
  a mentioned handle is matched without it (CC-DATA-151).
- `instagram_list_comments` now says that on a post boosted as an ad the
  listing also includes the comments on the ad, which the post's
  `comments_count` leaves out (CC-COM-30).
- `instagram_list_comments`, `instagram_create_comment` and
  `instagram_reply_to_comment` now say what Meta allows on a collaborative
  post the account co-authored but does not own: its comments are served only
  by `collaborative_media_comments`, which this server does not call, and a
  collaborator may not comment or reply there (CC-COM-29).
- `instagram_hide_comment` and `instagram_unhide_comment` now say only the
  owner of the media a comment is on may hide or unhide it (CC-COM-28).
- `instagram_get_account_insights` now says its figures can lag up to 48
  hours, so the most recent day may read low, as `instagram_get_media_insights`
  already did (CC-INS-36).
- `instagram_get_audience_demographics` now says Meta returns only the top 45
  values of each breakdown and counts only people it has demographic data
  for, so the values can sum to less than the follower count (CC-INS-35).
- `instagram_get_mentioned_media` now says Meta strips the `@` from each
  mention in a caption the operated account did not write, so a caller
  matches the handle without it (CC-DATA-150).
- `instagram_get_online_followers` now says Meta does not return the metric
  for an account with fewer than 100 followers, and no longer calls it
  deprecated: Meta's current reference lists it with no deprecation note
  (CC-INS-34).
- `instagram_list_comments`, `instagram_list_comment_replies` and
  `instagram_get_comment` now request the comment's `from` and use its
  `username` when Graph discloses the author only there; an explicitly
  disclosed `username` still wins and `from` itself is never published
  (CC-COM-26, contributed in #20).
- `instagram_list_comments` no longer lists one reply twice when the edge
  returns it both inline under its parent and as its own top-level comment:
  the top-level duplicate is dropped and its `username` handed down to the
  inline reply (CC-COM-27, contributed in #20).
- `instagram_list_tagged_media` no longer says it lists newest first: Meta's
  IG User Tags reference documents no ordering. The description now tells the
  caller to sort by `timestamp` (CC-DATA-149).
- `instagram_get_hashtag_media` and `instagram_discover_business` now say that
  `media_url` is absent on video with copyrighted or licensed audio and on a
  reel whose owner turned off downloads (CC-DATA-148).
- `instagram_discover_business` now says that Meta returns no data for an
  age-gated business account, so such a public handle cannot be read
  (CC-DATA-147).
- `instagram_list_media`, `instagram_list_stories` and `instagram_get_media`
  now say that Meta omits `media_url` on any video with copyrighted or licensed
  audio, Instagram library audio and the account's own media included
  (CC-DATA-146).
- `instagram_list_tagged_media` and `instagram_get_mentioned_media` now say
  when `media_url` is absent: Meta omits it on video with copyrighted or
  licensed audio and on a reel whose owner turned off downloads (CC-DATA-145).
- `instagram_list_tagged_media` no longer lets an empty page read as "nobody
  tagged the account": Meta's IG User Tags reference says private media are
  never returned on the `/tags` edge. The description now says so
  (CC-DATA-144).
- `instagram_search_hashtag` refuses a hashtag containing an emoji before
  calling Graph: Meta's reference says emoji are not supported in a hashtag
  query, and a queried hashtag counts against the 30-unique budget
  (CC-DATA-143).
- `instagram_list_stories` no longer says an empty result means no story is
  live: Meta's stories edge never returns live video stories or stories
  created by resharing a story, and returns one caption per story. The
  description now says so (CC-DATA-142).
- `instagram_reply_to_comment` now states the limits Meta documents for
  replies: a reply to a reply is added under the top-level comment, and a
  hidden comment or a comment on live video cannot be replied to (CC-COM-25).
- `instagram_list_media` and `instagram_get_media` now say what `like_count`
  and `comments_count` count: this media only, without likes and comments on
  an album's items or on promoted copies of the post, with `comments_count`
  including replies but not the caption (CC-DATA-141).
- Two writers saving credentials at once could both run, so one profile's
  new token was lost: a waiter that found the store's lock just released
  judged it stale and removed the lock another writer had created in that
  moment. A lock that is gone is no longer judged, and a stale lock is cleared
  only if it is still the same file (CC-CFG-90).
- `instagram_get_media` no longer requests `permalink` on carousel children:
  Meta's reference says it cannot be used on album children, and a refused
  field would fail the whole album read. The album keeps its own `permalink`
  (CC-DATA-140).
- `instagram_get_hashtag_media` now states the limits Meta documents for
  `top_media` and `recent_media`: recent media covers only the last 24 hours
  and is not always in order, neither edge returns promoted or ad media, and
  `media_url` and `like_count` can be absent (CC-DATA-139).
- `instagram_set_comments_enabled` now says that Meta does not support the
  comment toggle on live video media, as the IG Media reference states
  (CC-COM-24).
- `doctor` and `instagram_token_status` say that Meta answers `debug_token`
  only for an app access token or an app developer's token, while Path B
  sends the profile's own token. A working token of a user with no developer
  role on the app can fail introspection; `doctor` now prints that under the
  failure line and points at the reachability check (CC-AUTH-81).
- The comment tools now state the limits Meta documents for them. Meta refuses
  `instagram_get_comment` on a comment found through an @mention (read it with
  `instagram_get_mentioned_comment`). Only the owner of the commented media can
  delete a comment, even when its author asks. Live-video comments cannot be
  hidden, unhidden or deleted, and can be read only during the broadcast
  (CC-COM-23).
- The hashtag tools now say that `instagram_get_hashtag_media` spends the
  30-unique-hashtags per 7 days budget. Meta counts each `top_media` /
  `recent_media` read as a query of that hashtag, even when its id is already
  known, but only `instagram_search_hashtag` was described as spending it.
  The search's advisory counter still counts searches only, and its
  description now says so (CC-DATA-138).
- `instagram_get_media_insights` now says that a story with fewer than 5
  viewers is refused with code 10. That answer is labelled `permission`, but
  re-authenticating does not fix it. The description also notes that carousel
  children have no insights and that figures can lag up to 48 hours.
  Troubleshooting's code-10 section no longer sends that case to `login`
  (CC-INS-33).
- `instagram_get_hashtag_media` no longer reports page 2 onwards of
  `top_media` / `recent_media` as stuck. Meta documents these edges' `after`
  cursor as the same on every page, and it still fetches the next one, so a
  cursor equal to the one sent is now handed back as the next position with
  `truncated: false`, instead of `truncated: true` and the same-cursor note
  (CC-DATA-137).
- `instagram_list_recently_searched_hashtags` asks for 30 entries per page
  (`limit=30`), Meta's documented maximum for the edge. Without a `limit`,
  Graph serves 25 per page by default and documents no cursor for this edge, so
  an account that had searched 26–30 hashtags could be reported as 25 used
  with `truncated: false` (CC-DATA-136).
- `instagram_get_audience_demographics` refuses `engaged_audience_demographics`
  with `last_14_days`, `last_30_days`, `last_90_days` or `prev_month` before
  the call. Graph API v20.0 stopped serving those windows for the engaged
  audience on every version from 2024-08-19, so the call failed upstream and
  took a `follower_demographics` asked for beside it down too. The refusal
  names `this_month` and `this_week`. `follower_demographics` still accepts all
  six timeframes, and no enum value was removed (CC-INS-32).
- `login` and `refresh` now replace a mixed-case spelling of the profile's keys
  (`IG_PROFILE_Work_ACCESS_TOKEN` for profile `work`) instead of appending the
  upper-case key below it. Before, the old token stayed on disk and could
  still be the one loaded, with no expiry (CC-CFG-89).
- `login --profile <name>` no longer stores the default profile's `IG_ACCOUNT_ID`
  as the named profile's account id; it falls back to
  `IG_PROFILE_<NAME>_ACCOUNT_ID`, then the returned `user_id` (CC-CFG-84).
- `login` no longer echoes an app secret in its unknown-argument refusal: a
  single-dash `-x=` token is named only up to `=`, and a bare hex secret is
  masked (CC-CFG-83).
- A blank `IG_*` value (`IG_ACCESS_TOKEN=""`) in the client environment or an
  env file no longer shadows a real value in a later env file (CC-CFG-81).
- `login` refuses a `--redirect-uri` that is not `http:` before the authorize
  URL is printed.
- Usage refusals escape control characters in the echoed argument, so an ANSI
  sequence or a newline cannot repaint the terminal or forge a line
  (CC-PROC-214).
- `discover_business` withholds a media cursor equal to the `mediaAfter` it was
  sent, so a client cannot loop on the same page (CC-DATA-134).
- The untrusted-text fence also defangs fullwidth and small-form forgeries of
  its delimiters, found through an NFKC fold (CC-DATA-125).
- A `Retry-After` too large to state (past 2^53 ms, or parsed as `Infinity`) no
  longer reads "a Infinity s wait … retry in ~Infinity h"; the call still fails
  fast, without the numbers (CC-RATE-19).
- Comment hide, unhide, delete and comments-toggle writes answered with a bare
  JSON `false` are reported as declined instead of done, and a `null` answer no
  longer fails with a raw `TypeError` (CC-COM-21).

### Security

- `zod` goes from `^4.2.0` (4.6.5) to `^4.6.7` (GHSA-mrhx-c7xc-m3w5, high:
  validating an oversized constrained collection could exhaust memory).
- The lockfile resolves `hono` 4.13.18 and `@hono/node-server` 2.1.8 (reached
  through `@modelcontextprotocol/node`), clearing their **moderate** advisories,
  among them a backslash path-separator bypass of proxy path rules
  (GHSA-jpvv-r467-5p4w) and an unhandled `ECONNRESET` crash
  (GHSA-qv5m-9pm6-hqp3). `npm audit --omit=dev` reports zero advisories again.
  Both stay inside the SDK's declared ranges, so a fresh `npm install` of the
  published package already picks them up.

## [0.8.0] — 2026-10-13

### Added

- `--help`/`-h` print usage and exit 0; an unknown subcommand or flag exits 2
  instead of starting the stdio server (0.7.0 treated every argument as a start).
- `scripts/build-mcpb.sh` builds a lean MCPB bundle (~3 MB) from the npm tarball
  contents plus production dependencies.
- `scripts/live-qa.mjs` and `docs/live-qa.md`: one-command live verification of
  T-E1–T-E4 and the open `[verify]` probes, read-only unless `--write` is confirmed.
- `server.json` declares `IG_AUTH_MODE`, `IG_WRITE_MODE` and `IG_TOOL_PACKAGES`.
- List, media, comment and insights results report what was left out
  (`omittedWithoutId`, `omittedValues`, `repliesTruncated`, `paging.truncated`)
  instead of dropping it silently.
- `discover_business`: new `mediaAfter` input and `mediaPaging` output. The
  nested media edge now reports `truncated: true` with an `after` cursor when
  Instagram returned one; pass it back as `mediaAfter` (sent as
  `media.after(<cursor>)`) to read the next page of the profile's media
  (CC-DATA-116).
- Composite publish previews (`post_image`, `post_reel`, `post_story`) now show
  `details.caption.excerpt` (flattened, cut after 200 code points with `…`) and
  `details.media_hosts` (the distinct hosts Instagram will fetch from; never the
  path, query or userinfo) (CC-PUB-60).
- A resume (`resumeContainerId`) that also receives media inputs now warns, in the
  preview and the applied result, that those inputs are ignored and names them
  (CC-PUB-59).
- `token_status` and `doctor` report an `expiring_soon` state (a `doctor` WARN)
  when the Path B data-access window closes within 7 days.

- `instagram_list_stories`: a read-only tool (package `media`) that lists the
  account's live stories from `GET /{ig-user-id}/stories`. It is paged like
  `instagram_list_media`, captions are fenced, and it covers only Instagram's
  24-hour window. The tool count goes from 28 to 29 (CC-DATA-119).
- `manifest.json` (MCPB) now declares a `tools` array — every tool of the `all`
  surface with its first-sentence summary — so Claude Desktop's Extensions detail
  pane lists the tools. It is generated from the registry by `npm run gen:manifest`
  and locked by a drift gate in `test/release/mcpb-manifest.test.ts`.
- The MCPB bundle has been built (`scripts/build-mcpb.sh`, 3.4 MB) and smoke-tested
  locally: the unzipped bundle starts as `manifest.json` launches it and lists its
  tools over stdio without any network call.

### Changed

- **Breaking for clients that parsed it:** an error result no longer carries
  `structuredContent.error`. SDK clients validated that envelope against the
  tool's output schema and turned every typed error into `-32602`; the typed
  error is now the text line `Instagram error (<kind>): <message> (code N,
  subcode M)`.
- An unresolved MCPB placeholder (`${user_config.X}`) in an `IG_*` variable is
  treated as unset.
- The MCPB manifest pins `IG_AUTH_MODE` (default `ig-login`), so filling both app
  fields no longer switches a Path-A token to `fb-login`.
- The recorded token expiry is bound to a fingerprint of the token it was written
  for; a record for a different token is ignored.
- The Claude Code plugin moved to `plugins/instagram-mcp-ai/` and the marketplace
  entry now reads `"source": "./plugins/instagram-mcp-ai"`. With `"source": "./"`
  Claude Code copied the whole repo into its plugin cache and ran `npm ci` on the
  root `package.json`, about 88 MB of dev dependencies per install. The plugin
  directory holds no `package.json`, so the cached copy is a few kilobytes.
  `/plugin marketplace add IvanBBaev/instagram-mcp` is unchanged.
- Migrated to MCP TypeScript SDK v2 (`npx @modelcontextprotocol/codemod v1-to-v2`
  plus hand fixes). Runtime dependencies: `@modelcontextprotocol/sdk` 1.x is
  replaced by `@modelcontextprotocol/server` and `@modelcontextprotocol/node`
  (the Node HTTP adapter for Streamable HTTP), and `zod` goes from 3 to 4. The
  tool names, profiles, arguments and output fields are unchanged. **User-visible**
  in the published `tools/list` schemas: `$schema` is now JSON Schema draft
  2020-12 (was draft-07); integer fields with no declared bound advertise the
  safe-integer range as `minimum`/`maximum`; open (passthrough) objects publish
  `additionalProperties: {}` instead of `true`; record-shaped fields add
  `propertyNames: {"type": "string"}`; the recursive comment shape is published
  once under `$defs` and referenced by `$ref`; and the `userTags` item object no
  longer advertises `additionalProperties: false` (unknown keys in a tag were,
  and still are, dropped rather than rejected). Input-validation messages now use
  zod 4's wording (e.g. `Invalid input: expected string, received number`).
- A bare `IG_TOKEN_EXPIRES_AT` record (`<seconds>` with no token fingerprint) is
  still read, but `token_status` and `doctor` now report it as unverified in every
  dated state, `valid` and `never` included, instead of presenting it as a fact
  about the current token (CC-AUTH-70).
- The Path A expiry note now reads "This is the expiry `login`/`refresh` recorded
  in … for this token."
- A JSON text block now has key-name masking too: an `access_token` value that
  was masked only in `structuredContent` is now `[REDACTED]` in the text as well
  (CC-DATA-104).
- `summarizeDataAccessExpiry` in `src/api/account.ts` is the one place that reads
  `data_access_expires_at`, and both `token_status` and `doctor` use it, so the two
  diagnostics cannot disagree (CC-AUTH-77).
- README lists the `--app-id` / `--app-secret` login options; `docs/auth.md` §2 links the setup guide instead of a "future README".

- A still-image URL field (feed image, story image, reel cover) whose URL ends in
  a video extension now draws its own warning ("suggests a video, but this field
  takes a still image") instead of the non-JPEG one (CC-PUB-23).
- `instagram_post_image`, `instagram_post_reel` and `instagram_post_story` return
  their warnings as `warnings` on every applied result (`published`,
  `already_published`, `in_progress`), not only in the preview (CC-PUB-25).
- A relative config directory now resolves against the config home, not the
  process working directory (CC-CFG-11).
- The untrusted-text renderer blanks invisible renderers in its visible-text view
  (CC-DATA-126), and a fenced block defangs near-miss delimiters to `⟦…⟧` instead
  of the old `[ /UNTRUSTED]` rewrite (CC-DATA-125).
- The error-text token stripper and the secret redactor now share one set of
  token-shape backstops (`src/core/token-shapes.ts`) (CC-PROC-19).

- `instagram_set_comments_enabled` belongs to the `comments` package instead of
  `media`, so package allow, deny and read-only selection treat it as a comments
  tool (CC-PROC-9).
- `instagram_discover_business` publishes `id` as required. A profile-less answer,
  or a profile without a usable id, is now an `upstream` error instead of a
  note-only or id-less result (CC-DATA-32, supersedes CC-DATA-79).
- The `mediaAfter` description states that a cursor taken from a different
  username is not detected (CC-DATA-133).

### Removed

- The unused `text()` result builder in `src/mcp/result.ts`; every tool result is
  JSON (CC-DATA-114).
- The unused `needsRefresh` helper in `core/refresh.ts`; refresh stays
  operator-driven (CC-AUTH-67).

### Fixed

- Redaction of the `login` failure line, stray expiry records, and missing
  `quota_usage` no longer read as 0 — see `docs/corner-cases.md` audit waves 5–7.
- A single-page listing (`list_media`, `list_stories`, `list_comments`,
  `list_tagged_media`, `get_hashtag_media`) that Instagram answers with the same
  cursor it was sent now reports `truncated: true` with the same-cursor note the
  `fetchAll` walk uses, instead of offering that cursor as the next page and
  inviting an endless re-read of one page (CC-DATA-134).
- `instagram_get_account_insights` with `metric_type: "time_series"` now defaults to
  `reach`, the only account metric Instagram serves as a time series, and refuses
  any other metric with it before a call; a bare `time_series` used to request all
  eleven metrics and always fail (CC-INS-25).
- `instagram_get_account_insights` now refuses a `since` after `until` instead of
  forwarding the inverted window (CC-INS-26).
- `instagram_get_audience_demographics` now sends `period=lifetime`, which Meta
  marks required (CC-INS-27).
- `login` no longer waits forever on a token endpoint that accepts the connection
  and never answers: each OAuth exchange now has the same 30 s timeout as
  `refresh` (CC-AUTH-72).
- `login` no longer follows a redirect from a token endpoint. A 307/308 on the
  Instagram code exchange used to re-send the app secret and the authorization
  code to the redirect target; like `refresh`, it now fails instead
  (CC-AUTH-73).
- A `Retry-After` value that is neither delta-seconds nor an IMF-fixdate (`1.5`,
  `-1`, `+5`, `60,`) now falls back to exponential backoff. V8 read these as
  dates in 2001 or 1960, so the retry fired with no delay (CC-RATE-17).
- A media URL (`imageUrls`, `imageUrl`, `videoUrl`, `coverUrl`) containing a
  control character is refused as not a well-formed https URL. The parser silently
  dropped a trailing newline or a tab/LF inside the host, so the URL was judged
  valid while the raw string, sent to Graph unchanged, named a different host
  (CC-PUB-57).
- `IG_PRETTY_JSON=true` now pretty-prints the text block of every tool, and of the
  write gate's preview and refusal results; 25 of the 28 tools used to ignore it
  (CC-DATA-30, CC-DATA-112).
- `token_status` no longer reports a Path B `data_access_expires_at` of `0` as a
  data-access window that closed in 1970; `dataAccessExpiresAt` is absent, as when
  Meta omits the field (CC-DATA-113).
- `login` and `refresh` record the expiry when Meta quotes `expires_in` as a
  canonical non-negative integer string; any other string still leaves no record
  (CC-AUTH-69).
- A Path B `debug_token` `expires_at` outside the recorded range (milliseconds,
  negative, fractional, past year 9999) reads as unknown, as Path A already did,
  instead of a token valid until year 58692 (CC-AUTH-68).
- A blank or relative `HOME` / `USERPROFILE` is refused, naming the variable,
  instead of putting `~/…` and the default config home under the cwd
  (`HOME="   "` wrote `<cwd>/   /instagram-mcp-ai/.env`) (CC-CFG-69).
- **Behaviour change:** a relative `IG_ENV_FILE` now stops the server at
  start-up, as `login` / `refresh` already refused it; it used to be read
  relative to the MCP client's cwd (CC-CFG-70).
- An unexpanded `${user_config.X}` template written as a value inside an env
  file reads as unset, as it already did in the client's environment (CC-CFG-71).
- A symlinked store is resolved again under the write lock, and a link re-pointed
  in between refuses the write (CC-CFG-72); every link in a chain is
  owner-checked, not only the first (CC-CFG-73).
- Every directory on the way to the credentials store — plain, symlinked, or
  the one a link leads to — must be owned by you or by root; one owned by another
  user refuses the write. A `..` in a link target is climbed from where a
  directory link led, as the kernel does, instead of being cancelled as text
  (CC-CFG-74). **Behaviour change:** an `IG_ENV_FILE` inside another user's
  directory is now refused.
- A blank or relative `HOME` / `USERPROFILE` is refused for the default write
  journal too, instead of putting the audit trail under the cwd; the default is
  resolved when read, so importing the settings never fails on it (CC-CFG-75).
- `login` / `refresh` write an `IG_ENV_FILE` with a `..` after a symlinked
  directory to the file the server loads, not to a lexically normalized one
  (CC-CFG-76).
- A Path B `debug_token` `data_access_expires_at` outside the recorded range reads
  as unknown with a warning, as `expires_at` already did, instead of a far-future
  data-access date (CC-AUTH-71).
- A `fetchAll` media or comment listing that hits an expired token, a missing
  permission, a rate limit or a Meta outage after the first page now reports that
  error. It used to return the pages read so far with a "cursor may be stale —
  restart the listing" note. Only an invalid cursor still keeps the partial
  result (CC-DATA-105).
- `instagram_discover_business` answered with a JSON `null` body now returns the
  "no profile" note instead of an internal `TypeError` (CC-DATA-106).
- An own `__proto__` key in a tool result's JSON body is kept, with its value
  redacted, instead of silently vanishing from the result (CC-DATA-107).
- `list_media`, `list_comments`, `list_tagged_media`, `list_linked_accounts` and
  `get_hashtag_media` now read the end of a listing from a missing `paging.next`,
  as Graph documents, instead of from a missing `paging.cursors.after`, which Graph
  still sends on the last page. The last page no longer hands back a resume
  `after`, a `fetchAll` whose cap lands exactly on the final page boundary is no
  longer reported `truncated`, and `fetchAll` no longer spends one extra request
  past the end. A page with `paging.next` and no cursor resumes from the `after`
  in that URL (CC-DATA-115).
- `login`: a token exchange that times out or fails in transport (connection
  refused, DNS, a refused redirect) now rejects as a typed `InstagramError`
  (kind `upstream`, original error on `cause`), like every other exchange
  failure and like `refresh`; the printed `login failed:` line is unchanged
  (CC-AUTH-74).
- `login`: an exchange answering with a whitespace-only `access_token` is
  refused at that exchange with "did not include an access_token", instead of
  being sent on beside the app secret and failing later with a misleading
  persist error (CC-AUTH-75).


- A media URL whose scheme is not followed by exactly `//` (`https:/cdn/a.jpg`,
  `https:cdn/a.jpg`, `https:///cdn/a.jpg`), or that has a backslash before its query,
  is now refused as not a well-formed `https://` URL. The URL parser silently
  repaired these shapes to `https://cdn/…` for the check, while the raw string was
  what Graph received (CC-PUB-58).

- `discover_business` no longer drops the nested media edge's paging, which
  made a capped media list look like the account's complete output. A cursor
  that cannot be sent back is reported as `truncated: true` with the
  unusable-cursor note, never as the end (CC-DATA-116).
- `reply_to_comment` and `create_comment` now refuse a whitespace-only
  `message` before any call, as CC-COM-6 always stated. Previously only an
  empty string was refused, so `"   "` reached Graph as a public write. A
  message with real text is still posted exactly as written, untrimmed
  (CC-COM-18).
- `get_comment` no longer fails the whole read with MCP error -32602 when the
  nested `media` context carries a `media_type` or `permalink` of the wrong
  type (`null`, a number). The mistyped field is dropped, as it already was on
  the comment itself (CC-COM-19).


- `doctor` now reports the Path B data-access window (`data_access_expires_at`), which
  closes independently of the token. It prints `OK` while the window is open, `WARN`
  once it has closed, and `INFO unknown` for a value that is not an instant. It prints
  nothing when Meta reports no window or `0`. Before this, a valid token with a closed
  window showed only OK token lines (CC-AUTH-77).
- `instagram_token_status` now adds a warning when the data-access window has already
  closed, next to any token-expiry warning. Before this, it published the past date
  with no warning, so a token whose data reads all fail looked healthy (CC-AUTH-77).
- The wire-value renderer used by the timestamp guards and `doctor` no longer throws on a value that cannot be turned into a string at all (a circular object with no prototype, a revoked proxy); it renders `[unrenderable]` instead, as its "never throws" contract promises. (CC-DATA-128)

- `instagram_list_media` no longer claims to list stories. Instagram's media edge never returns story media (they live on a separate stories edge), so the description now lists feed posts, reels and albums, says stories are not included, and drops the "counts on stories" wording; `docs/tools.md` and the README tools table follow. (CC-DATA-118)

- `server.json` described `IG_ACCOUNT_ID` as skipping a lookup and disambiguating between reachable accounts; no lookup exists. It now matches `manifest.json`: optional with an Instagram-Login token (calls address `me`), required with a Facebook-Login token.
- `docs/plugin-install.md` and the README Setup paragraph claimed the npm package blocker was fully cleared; the plugin manifest pins `instagram-mcp-ai@0.8.0`, which is not published yet (npm has 0.7.0), so the docs now say the launcher resolves only once the pinned version is published.
- `docs/architecture.md` said 429 is retried on any method; only idempotent calls (GET by default) are retried, and POST/DELETE is never replayed, matching `core/http.ts` and operations.md.
- `docs/index.html` listed the `core` profile as 24 tools (it is 25), omitted the `after` / `mediaAfter` cursor parameters of `list_linked_accounts`, `get_hashtag_media` and `discover_business`, understated the delete gate (`apply: true` or `IG_WRITE_MODE=apply`, plus `IG_ALLOW_DESTRUCTIVE=true`), and described `IG_ENV_FILE` and env loading inaccurately.
- `docs/troubleshooting.md` quoted a paraphrase of the auth-path refusal; it now quotes the real message shape (`Tool '…' is not available on the '…' auth path`).

- Every URL field in the published input schemas now carries its own description,
  instead of a shared `$ref` that JSON Schema draft-07 hid it behind (CC-PUB-35),
  and a `pattern` (`^ *[Hh][Tt][Tt][Pp][Ss]:\/\/`) that matches the server's own
  message (CC-PUB-36).

- `instagram_get_media` no longer fails a whole album read when the `/children`
  fallback fails; it returns the detail with a note naming the error kind
  (CC-DATA-120).
- `instagram_create_comment` and `instagram_reply_to_comment` refuse a message made
  only of zero-width or invisible characters (CC-COM-20).
- The start-up refusal for an unreadable `IG_ENV_FILE`, and the refusal for a
  relative one, now quote the path with every line break and invisible character
  escaped, so a file name can no longer split the refusal into a forged stderr line
  (CC-CFG-79).
- A single string sent to a list argument (`post_image.imageUrls`,
  `create_media_container.children`, or `metrics` on the three insights tools)
  is again refused with the type error alone. Since the zod 4 upgrade, the refusal
  also carried a misleading `Too big: expected string to have <=10 characters`
  (or `>=1 characters`). Item-count limits on real lists and the published
  `minItems` / `maxItems` are unchanged (CC-PUB-67).
- `login` with an `http:` redirect URI that names no port (or names `:80`, which
  the URL parser drops) now listens on port 80, where the browser is sent. It used
  to listen on 8723, so the redirect never arrived and the login waited until
  the five-minute timeout (CC-CFG-82).

### Security

- The production dependency tree is clear of audit advisories again.
  `@modelcontextprotocol/sdk` goes from `^1.30.0` (1.30.0) to `^1.32.1`
  (GHSA-6qxp-vccf-f47h, high: the SDK's OAuth *client* could send credentials to
  an authorization server chosen by the MCP server), and the lockfile refresh
  moves its transitive `proxy-addr` 2.0.7 → 2.0.8 (GHSA-jqcg-44mw-7w3h, critical),
  `fast-uri` 3.1.7 → 3.1.8 (GHSA-hrr3-gc8f-f4qj, moderate) and `ip-address`
  10.4.0 → 10.7.3 (four moderate classifier advisories); no `overrides` entry was
  needed. None was reachable here: this package is an MCP server and never loads
  the SDK's OAuth client; its HTTP transport is `node:http` plus the SDK's
  `StreamableHTTPServerTransport`, so the SDK's express app and auth router —
  the only code that loads `express` (with `proxy-addr`) and `express-rate-limit`
  (with `ip-address`) — are never imported, and `src/` sets no `trust proxy` and
  classifies no IP address with a library. `fast-uri` is loaded, through the
  SDK's ajv validator, but only resolves the server's own schema ids.
- A Path-B (Facebook Login) call that is retried after a 429/5xx, or that waits for
  a concurrency slot, is now signed again when it is sent. Before, every attempt
  reused the `appsecret_time` and `appsecret_proof` minted for the first one, up to
  minutes stale, which widened the replay window and could make Graph refuse the
  retry (CC-AUTH-79).
- A secret redactor that throws while masking a tool result (a JSON body nested
  too deep to walk, for one) now withholds the result like any other unusable
  redaction, instead of letting the exception's own message reach the client
  unredacted (CC-DATA-108).
- A tool result's text block no longer carries invisible characters. Before, it was
  plain `JSON.stringify` of the payload, which leaves DEL, C1 controls, bidi
  overrides, zero-width and tag characters and U+2028/U+2029 raw. So a caption,
  username, id or cursor could reorder what the model reads, hide text, or break the
  line and forge an `Instagram error (…)` frame. Each such character is now a JSON
  `\uXXXX` escape, so the text still parses to `structuredContent`. The escaping is
  applied in the registry after secret masking, on error results too.
  `structuredContent` still carries wire text as received, so emoji ZWJ sequences
  and right-to-left marks are preserved. The rule is documented in
  docs/security.md §7 (CC-DATA-102, CC-DATA-103).
- A tool result's JSON text block is now redacted as a parsed value and
  re-serialized, so key-name masking and a registered secret that contains a
  character JSON escapes both reach the text, not only `structuredContent`. If the
  redacted value cannot be serialized, the result is withheld (CC-DATA-104).
- A container or child id that Graph returns is quoted with visible escapes and a
  64-character cap in publishing errors and acknowledgements unless it matches the
  Graph id grammar, so a forged id cannot break the line and fake a "Published"
  message (CC-PUB-56).
- `login` now masks the app secret, the authorization code and both tokens in
  their form-encoded spelling (`%2B`, `%2F`, `%3D`, `+`) as well as raw, so a
  transport or persist error quoting an encoded request cannot print them
  (CC-AUTH-76).

- `discover_business`: the `mediaAfter` cursor is interpolated into a Graph
  field expression, which has no escaping. Like `username`, it is therefore
  pinned to a strict charset (`^[A-Za-z0-9_+/=-]{1,2048}$`) in the tool
  schema, and re-checked in the api layer. The refusal does not echo the value
  (CC-DATA-116).
- A `paging.next` URL that names `after` more than once is now read as an
  unusable cursor, where the first copy used to be followed silently (CC-DATA-117).
- The secret redactor, and the token stripper applied to Graph error text, no longer take quadratic time on a long identifier-like run that starts with `IG_` and repeats `IG` plus a letter. 200 000 such characters used to block the whole server for about 15 seconds. The same run now takes a few milliseconds. What is masked and what is kept is unchanged. (CC-DATA-121)
- A string wrapped in a `String` object (`new String(token)`) inside a value the redactor copies is now masked as one string. Before, it was copied one character per key, so no secret pattern could match it and the secret reached the log in pieces. Wrapped numbers and booleans now keep their value instead of becoming `{}`. (CC-DATA-122)

- A usage refusal no longer writes a secret into the host's log. `instagram-mcp-ai --access-token=<token>` (or a bare pasted token as the first argument) was refused with the whole token echoed to stderr, which MCP hosts keep in their log files. Both refusals, for an unknown subcommand and for an argument after `doctor` / `refresh`, now cut the echoed token at its first `=` and mask a token-shaped value as `[REDACTED]`. (CC-PROC-208)

- Path B now sends a time-bound proof: `appsecret_proof` is
  HMAC-SHA256(app_secret, `access_token|appsecret_time`), sent with
  `appsecret_time` from the injected clock, so a captured proof expires
  (CC-AUTH-15).
- Writes (POST) now carry `access_token` and the proof in the form-encoded body
  instead of the query string, so they stay out of proxy and access logs. GETs and
  the bodyless DELETE keep them on the query string (CC-PROC-25).
- Only the access token is registered with the redactor per request. The
  per-second `appsecret_proof` / `appsecret_time` are not, which would grow the
  registry without bound and mask matching digits inside Graph ids; the proof is
  covered by the 64-hex backstop.
- The redactor honours an inherited `toJSON` (CC-DATA-123) and masks keys named
  `access-token`, `app_secret`, `client_secret` and `authorization` in any
  separator spelling (CC-DATA-124).
- `login` / `refresh` now rewrite an env-store assignment written with dotenv's
  colon separator (`IG_ACCESS_TOKEN: …`) in place, instead of appending below it and
  leaving the superseded token on disk in plaintext (CC-CFG-78).
- `login` / `refresh` now split the env store on every line ending dotenv honours,
  including a lone CR. A superseded token in a CR-terminated stretch is no longer
  left on disk, and such a file no longer makes the write refuse (CC-CFG-80).
- A plain `Uint8Array` (a `TextEncoder` result, a stream chunk) whose bytes spell
  a token or a registered secret is now masked as a unit by the redactor, as a
  `Buffer` already was. Before, it was copied as one number per byte, which no
  secret pattern can match, so the secret reached the log byte by byte
  (CC-AUTH-80).
- `login` no longer echoes a token-shaped argument in its unknown-argument
  refusal. A token pasted as a positional (`login --path ig EAA…`) or after a
  single-dash slip (`-access-token=EAA…`) is now named `[REDACTED]`, as the entry's
  own refusals already do (CC-CFG-83).

## [0.7.0] — 2026-08-25

First published release. `0.7.0` rather than `0.1.0` because the feature surface
is complete — all 28 tools across five packages, both auth paths, four
distribution manifests — and what separates it from `1.0.0` is field validation
against live accounts, not missing functionality. The `0.0.1` that appeared in
the manifests before this tag was a pre-release placeholder and was never
published to any channel.

npm is the only channel published by this tag. The MCP-registry submission, the
MCPB bundle and the Claude Code plugin listing are separate manual steps (see
`docs/release-checklist.md`); their manifests carry `0.7.0` so they are ready to
submit, but carrying the version is not the same as being listed.

### Added

- **Frozen contracts + core substrate.** Shared type contracts (`ToolSpec`,
  `InstagramError` with a `kind` discriminant, `IgRequestFn`, `AuthProvider`,
  config/profile/settings shapes, injectable `Clock`); auth providers for both
  Instagram-login and Facebook-login paths with per-profile mode resolution and
  `appsecret_proof`; an HTTP client (`igRequest`) with a hard SSRF host allowlist,
  the retry/backoff matrix (`Retry-After` cap, per-host semaphore), usage-header
  parsing, and the `v25.0` version pin; a redaction layer masking configured
  secrets and token-shaped strings; the `InstagramError` taxonomy mapping the full
  Graph error/subcode table.
- **Read path.** `account` package (get account, list linked accounts, token
  status), `media` package (list/get media, toggle comments), and `insights`
  package (account/media insights, audience demographics, online followers) with
  the post-2025 `views`-based metric set, cursor pagination, and code-point-safe
  truncation.
- **Write path (through the write gate).** `publishing` package implementing the
  container → publish flow for feed images, carousels, Reels, and Stories
  (composite post tools with a poll budget, resumable containers, runtime quota
  checks), plus comment moderation (list/get/reply/create/hide/unhide/delete and
  tagged media). Every write is preview-by-default with `apply` to execute;
  irreversible deletes are double-gated; `media_publish` is never auto-retried.
- **Discovery** (Facebook-login only). Hashtag search with a local 30-per-7-days
  budget tracker, hashtag media, and business discovery of public competitor
  profiles.
- **CLI.** `login` (loopback OAuth for both paths with a checked `state`),
  `doctor` (token validity, account resolution, scope inventory, publishing quota,
  usage headroom, Meta-app Development/Live mode, config-tier report), and
  `refresh` (Path-A token refresh with a configurable threshold).
- **Transports.** stdio (default, stdout-purity guarded) and an opt-in,
  loopback-bound Streamable HTTP transport with a constant-time bearer check.
- **Distribution manifests for four channels.** `package.json` (npm) as the single
  source of truth, `server.json` (MCP registry), `manifest.json` (MCPB bundle for
  Claude Desktop) and `.claude-plugin/plugin.json` (Claude Code plugin, launching
  the server through a version-pinned `npx`). A release drift test asserts all
  four agree on the version, and the plugin manifest is deliberately excluded from
  the npm tarball.
- **Quality gate.** `npm run check` now runs `lint → format:check → build →
  coverage → audit`. Coverage is enforced by c8 `--check-coverage` thresholds
  rather than merely reported, and `npm run audit` hard-gates high-severity
  advisories in the runtime dependency tree (`--omit=dev`), with dev-only
  advisories surfaced informationally by `npm run audit:dev`.

### Fixed

- The **moderate** path-traversal advisory
  ([GHSA-frvp-7c67-39w9](https://github.com/advisories/GHSA-frvp-7c67-39w9)) in
  `@hono/node-server`, reached transitively through `@modelcontextprotocol/sdk`,
  is cleared: the lockfile now resolves a patched version, and
  `npm audit --omit=dev` reports zero advisories in the runtime tree.

### Known limitations

- No tool has been exercised against a live Instagram account by CI. The suite is
  fully offline by construction — every test injects its transport and a
  `globalThis.fetch` guard fails the test if a mutant reaches the network — so
  what is proven is behaviour against recorded Graph shapes, not against Meta's
  live responses. Live-probe scripts exist (`scripts/live-probe.mjs`) but are
  operator-run.

[Unreleased]: https://github.com/IvanBBaev/instagram-mcp/compare/v0.8.0...HEAD
[0.8.0]: https://github.com/IvanBBaev/instagram-mcp/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/IvanBBaev/instagram-mcp/releases/tag/v0.7.0
