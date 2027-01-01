# Tool Catalog Specification

> Design document. Tool names are final unless a review changes them; Graph calls
> are indicative (host depends on auth path — see [auth.md](auth.md)) and pinned to
> v25.0. Every input field carries a zod `.describe()`; every tool carries MCP
> annotations. Naming convention: `instagram_<verb>_<noun>`.

Legend: **RO** = `readOnlyHint: true` · **D** = `destructiveHint: true` ·
**I** = `idempotentHint: true`. All tools are `openWorldHint: true` (remote API).
Every schema auto-receives an optional `account` argument (multi-profile selector).

## Write safety (applies to every non-RO tool)

Mirrors the reference plan-and-apply gate:

- Every write tool accepts `apply?: boolean`. Without `apply: true` (and unless
  `IG_WRITE_MODE=apply`), the tool returns a **non-mutating preview** — what would
  be sent, to which endpoint, with which side effects — and performs **no write
  request**. A preview does not report publishing-quota impact; read it with
  `instagram_get_publishing_limit`.
- Previews **cannot pre-validate media URLs**: the server never fetches
  user-supplied URLs (SSRF policy — [security.md](security.md)), so reachability
  is only proven when Meta fetches the URL at container creation. The publishing
  tools' input descriptions state this limitation explicitly.
- Applied writes append to a local **write journal** (`IG_WRITE_JOURNAL`; default
  `$XDG_STATE_HOME/instagram-mcp-ai/writes.jsonl`, i.e. `~/.local/state/instagram-mcp-ai/writes.jsonl`
  when `XDG_STATE_HOME` is unset or relative).
- `instagram_delete_comment` and `instagram_delete_media` are additionally gated by
  `IG_ALLOW_DESTRUCTIVE=true`.

## Package `account`

| Tool | Ann. | Purpose / Graph call |
|---|---|---|
| `instagram_get_account` | RO | Profile of the operated account: `GET /{ig-id}?fields=username,name,biography,website,profile_picture_url,followers_count,follows_count,media_count`. The published `id` is the one Instagram returned: on Path A Meta documents it as the app-scoped user ID, which can differ from the professional-account `user_id` that `login` stores as `IG_ACCOUNT_ID` and webhooks carry (CC-AUTH-84) |
| `instagram_list_linked_accounts` | RO | Path B only: enumerate Pages + linked IG accounts: `GET /me/accounts?fields=name,instagram_business_account{id,username}` |
| `instagram_token_status` | RO | Token metadata: validity, path (A/B), scopes, expires-at, days-left warning (Path B introspection sends the profile's own token, and Meta answers `debug_token` only for an app access token or an app developer's token, so a working token of a user without a developer role can fail it — CC-AUTH-81; for an invalid token, `warning` says to run `login` and `tokenError` carries the code, subcode and message Meta reports — CC-AUTH-85; `limitedScopes` lists permissions granted for chosen assets only — CC-AUTH-86); rate-limit budget snapshot from last-seen usage headers. **Always registered**, even when `account` is denied or not selected (F-19) |
| `instagram_get_accounts_overview` | RO | Cross-account report (V3-F1, module `src/tools/fanout.ts`): for every profile opted in with `IG_FANOUT_PROFILES` (`*` or a comma list of profile names; an unknown name refuses the start), `GET /{ig-id}?fields=...` through that profile's own context (its own token, `accountId` or `me`), one profile at a time in configuration order. One row per profile (`name`, `authPath`, `accountId`, fenced `username`, follower / following / media counts) plus `totals` over the rows that succeeded. A failing profile is a row with `ok: false` and its `error` (`kind`, `message`), not a failed call. Without `IG_FANOUT_PROFILES` only the selected profile is read, `fanout` is `false` and `note` names the variable. Reads only: no write is fanned out, and any future fan-out write goes through each profile's own write gate |

## Package `media`

| Tool | Ann. | Purpose / Graph call |
|---|---|---|
| `instagram_list_media` | RO | Own media, cursor-paginated: `GET /{ig-id}/media?fields=id,caption,media_type,media_product_type,media_url,permalink,thumbnail_url,timestamp,like_count,comments_count`. Stories are not on this edge (Meta serves them on `GET /{ig-id}/stories`, read by `instagram_list_stories`), and Meta caps it at the 10K most recent media; the description says so (CC-DATA-153). `like_count` and `comments_count` count engagement on this media only: Meta's IG Media reference says they exclude likes and comments on album children and engagement on promoted copies of the post, and `comments_count` includes replies but not the caption; the tool descriptions say so (CC-DATA-141). On an `fb-login` profile it also requests `reposts_count`, `saved_count`, `shares_count`, `total_like_count`, `total_comments_count`, `total_views_count` and `media_audio_type` (never on `ig-login`); each is published only when it is a non-negative safe integer or, for `media_audio_type`, a plain vocabulary token, else dropped. Meta omits `media_url` on any video with copyrighted or licensed audio, Instagram library audio and the account's own media included; the description says so (CC-DATA-146). That Path B serves them on this edge is *[verify]*. Meta leaves the `@` out of mentions in a caption unless the token's user can perform admin-equivalent tasks on the Page connected to the account that wrote it; the description says so (CC-DATA-151). Meta serves `reposts_count`, `saved_count` and `shares_count` only on feed posts and reels (never on a story), `saved_count` only to the owner or an accepted collaborator, and `media_audio_type` only on video (CC-DATA-154). The `total_*` counts cover every surface, promoted copies of the post included, and `total_views_count` is for video only (CC-DATA-158). Optional `since`/`until` (Unix seconds) limit the listing to a time range and go out on every page; `since` after `until` is refused before the call (CC-DATA-156). |
| `instagram_list_stories` | RO | Own **live** stories, cursor-paginated: `GET /{ig-id}/stories` with the `list_media` field set and paging. Only stories inside their 24-hour window are on this edge, so an empty result means none is live, not that none was posted. Meta's IG User Stories reference also says the edge never returns live video stories or stories created by resharing a story, and returns only one caption per story even if it has several; the description says so (CC-DATA-142). stories carry no `like_count`/`comments_count` (CC-DATA-119). On an `fb-login` profile it also requests `reposts_count`, `saved_count`, `shares_count`, `total_like_count`, `total_comments_count`, `total_views_count` and `media_audio_type` (never on `ig-login`); each is published only when it is a non-negative safe integer or, for `media_audio_type`, a plain vocabulary token, else dropped. Meta omits `media_url` on any video with copyrighted or licensed audio, Instagram library audio and the account's own media included; the description says so (CC-DATA-146). That Path B serves them on this edge is *[verify]*. Meta leaves the `@` out of mentions in a caption unless the token's user can perform admin-equivalent tasks on the Page connected to the account that wrote it; the description says so (CC-DATA-151). Meta serves `reposts_count`, `saved_count` and `shares_count` only on feed posts and reels (never on a story), `saved_count` only to the owner or an accepted collaborator, and `media_audio_type` only on video (CC-DATA-154). The `total_*` counts cover every surface, promoted copies of the post included, and `total_views_count` is for video only (CC-DATA-158). |
| `instagram_get_media` | RO | Single media by ID, same field set + `children{...}` for carousels. An album whose inline expansion is missing, empty or not a list falls back to `GET /{media-id}/children`. Each child carries `id`, `media_type`, `media_url`, `thumbnail_url` and `timestamp`, not `permalink`, which Meta's reference says cannot be used on album children; the album's own `permalink` links to it (CC-DATA-140). An album's `like_count` and `comments_count` leave out its children's (CC-DATA-141). `children` is omitted (never `[]`) when neither lists an item, and when the fallback call itself fails the detail is still returned, `children` omitted, with a `note` naming the error kind (CC-DATA-120). On an `fb-login` profile it also requests `reposts_count`, `saved_count`, `shares_count`, `total_like_count`, `total_comments_count`, `total_views_count` and `media_audio_type` (never on `ig-login`); each is published only when it is a non-negative safe integer or, for `media_audio_type`, a plain vocabulary token, else dropped. Meta omits `media_url` on any video with copyrighted or licensed audio, Instagram library audio and the account's own media included; the description says so (CC-DATA-146). That Path B serves them on this edge is *[verify]*. Meta serves a live video only while it is being broadcast and never media owned by a personal account (CC-DATA-152). Meta leaves the `@` out of mentions in a caption unless the token's user can perform admin-equivalent tasks on the Page connected to the account that wrote it; the description says so (CC-DATA-151). Meta serves `reposts_count`, `saved_count` and `shares_count` only on feed posts and reels (never on a story), `saved_count` only to the owner or an accepted collaborator, and `media_audio_type` only on video (CC-DATA-154). The `total_*` counts cover every surface, promoted copies of the post included, and `total_views_count` is for video only (CC-DATA-158). |

## Package `publishing`

The Instagram publish flow is **two-phase**: create a container, then publish it.
Media is **ingested by public URL** — Meta's servers fetch `image_url`/`video_url`;
the server never uploads local bytes for images (see design note below).

| Tool | Ann. | Purpose / Graph call |
|---|---|---|
| `instagram_create_media_container` | — | `POST /{ig-id}/media`. Feed image: `image_url` with **no `media_type` param** (`IMAGE` is not a valid value; neither is `VIDEO` — feed video *is* Reels) *[verified 2026-07-21]*. `media_type` = `REELS` / `STORIES` / `CAROUSEL` for the rest; `alt_text` (`altText`: ≤ 1000 code points, image containers only — refused with any `media_type` or without `image_url`), `video_url`, `caption`, `location_id`, `user_tags` (`userTags`, for a feed image, a reel or a story: at most 20, each `username` a plain handle matching `^[A-Za-z0-9._]{1,30}$`, `x`/`y` optional — CC-PUB-61; Instagram applies `x`/`y` to images and stories, not to reels — CC-PUB-74), `collaborators` (1–3 plain handles, sent as a JSON list; refused on `STORIES` and with `isCarouselItem` — set them on the album — CC-PUB-75), `children` (carousel: 2–20 container IDs; required with `CAROUSEL` and refused on any other kind — CC-PUB-70), `cover_url`/`thumb_offset` + `share_to_feed` (reels; `coverUrl` refused on any other kind, and Instagram ignores `thumb_offset` when a cover is set — CC-PUB-69), `is_carousel_item` (`isCarouselItem`: refused with any `mediaType`, `caption` or `locationId` — those go on the album — CC-PUB-68, CC-PUB-70), `is_ai_generated` (`isAiGenerated`: sent as given, `false` included; refused with `isCarouselItem: true` — label the album instead), `trial_params` (`trialGraduation`: `MANUAL` or `SS_PERFORMANCE`, sent as `{"graduation_strategy":…}`; `REELS` only — refused with any other kind), `audio_name` (`audioName`: `REELS` only — refused with any other kind — CC-PUB-75). Returns container ID. Meta caps container creation at 400 per account in a rolling 24 hours, published or not (CC-PUB-71) |
| `instagram_get_container_status` | RO | `GET /{container-id}?fields=status_code,status` → `IN_PROGRESS` / `FINISHED` / `ERROR` / `EXPIRED` / `PUBLISHED`. Video containers must reach `FINISHED` before publish; subcode 2207027 = still processing → keep polling, never re-create |
| `instagram_publish_media` | — | `POST /{ig-id}/media_publish?creation_id={container-id}`. **Never auto-retried** (duplicate-post risk). A partial success (`config_issue` such as `CAPTION_NOT_ATTACHED`, or a failed `caption_add_on_attachment_status`) is returned with a `partial_note`; the composite publishers carry the same keys |
| `instagram_get_publishing_limit` | RO | `GET /{ig-id}/content_publishing_limit?fields=quota_usage,config` — quota total read at **runtime** from `config.quota_total` (Meta docs conflict: 100 vs 50 — never hardcoded) *[verified 2026-07-21]*; carousel = 1. Counts publishes only — the 400-containers-per-24-h creation cap is not reported here (CC-PUB-71) |
| `instagram_post_image` | — | **Convenience composite**: container + poll + publish for a single image/carousel in one call; the preview shows the full plan. `altTexts` (optional) is one alt text per `imageUrls` entry, in order — each goes on its own image (a carousel child, never the album); a count mismatch is refused. `isAiGenerated` labels the single image, or the carousel album only (never a child). Instagram crops every carousel image to match the first, 1:1 by default; the description says so (CC-PUB-73). `collaborators` adds 1–3 plain handles as collaborators, on the single image or the album (CC-PUB-75) |
| `instagram_post_reel` | — | Convenience composite for `REELS` (video URL, cover, share_to_feed, `isAiGenerated`, `trialGraduation` for a trial reel shown to non-followers first). `userTags` tags at most 20 plain handles; a reel tag has no `x`/`y`, so either one is refused (CC-PUB-74). `collaborators` adds 1–3 plain handles as collaborators, and `audioName` names the reel's audio (CC-PUB-75). `videoUrl` states Meta's reel limits: 3 s–15 min, ≤ 300 MB (CC-PUB-72) |
| `instagram_post_story` | — | Convenience composite for `STORIES` (image or video, `isAiGenerated`). `caption` is sent as given; Instagram shows it on the story since 2026-10-20 (CC-PUB-79). `userTags` mentions at most 20 plain handles, with optional `x`/`y` (CC-PUB-74). There is no `collaborators`: Instagram does not support them on stories (CC-PUB-75). `videoUrl` states Meta's story video limits: 3–60 s, ≤ 100 MB (CC-PUB-72) |
| `instagram_delete_media` | **D** | `DELETE /{ig-media-id}` on `graph.facebook.com` — irreversible; double-gated (apply + `IG_ALLOW_DESTRUCTIVE`). **Path B only** (Meta documents Facebook Login only) and needs `instagram_manage_contents` (in the `fb-login` default scopes). Posts, carousels (the whole album), reels and stories; ad posts and single carousel children are not deletable *[verified 2026-10-27 against the Meta changelog and IG Media reference; live behaviour *[verify]*]* |

**Design note — media hosting**: because ingestion is URL-based, publishing a local
file requires a publicly reachable URL. v1 documents this constraint honestly and
accepts only URLs. A later phase may add an opt-in helper that uploads to
**operator-configured** storage (e.g. their S3 bucket); the server will never spin up
tunnels or anonymous hosting. Caption limits (2200 code points, 30 hashtags, 20
@tags), carousel bounds (2–20 children) and well-formed `https://` URLs are refused
before the call is made. Pixel format, byte size, aspect ratio and duration are NOT
checked here — the server never fetches a media URL, so it never sees the bytes; a
clearly non-JPEG extension only warns, and the container is created anyway. Meta
rejects the rest at fetch time, which costs a publishing slot. Meta's own limits, to
size media against before spending one: **JPEG only** for every still image (feed,
story and reel cover; PNG is not supported), ≤ 8 MB, aspect 0.8–1.91; reels 3 s–15
min, **≤ 300 MB**; stories video 3–60 s, ≤ 100 MB *[verified 2026-07-21 against
official docs; re-read 2026-12-22]*.

**Hashtags.** Instagram has allowed up to 5 hashtags per post or reel since 2025-12-18,
while Meta's API reference still says 30. A caption with 6–30 hashtags is therefore not
refused: the container tool, `post_image` and `post_reel` add a warning to the preview
and to the applied result (CC-PUB-77).

**What a preview cannot show.** Text and URLs are sent to Instagram as written, but a
preview flattens, masks or shortens them. A warning names the argument when they differ
(CC-PUB-78): invisible or text-direction characters (zero-width, bidi override), text
that looks like an access token or another secret, and a user name or password inside a
media URL. The container tool, the three composites and both comment writes
(`reply_to_comment`, `create_comment`) carry it in the preview and in the applied result.
Emoji sequences, and joiners in scripts that need them, are shown and draw no warning.

**Format hints and the composite preview.** A still-image field (feed image, story
image, reel cover) whose URL's last path segment ends in a clearly non-JPEG image
extension draws the "suggests a non-JPEG image" warning; one ending in a video
extension (`.mp4`, `.mov`, `.webm`, …) draws a separate "suggests a video, but this
field takes a still image" warning (CC-PUB-23). Video fields are never hinted. The
composites (`post_image`, `post_reel`, `post_story`) carry these warnings in
`details.warnings` of the preview and again as `warnings` on every applied result —
`published`, `already_published` and `in_progress` — so a caller under
`IG_WRITE_MODE=apply`, who never sees a preview, still reads them (CC-PUB-25). A
resume (`resumeContainerId`) publishes the existing container unchanged, so any
media input passed beside it is named in a warning as ignored (CC-PUB-59). A fresh
composite preview shows `details.caption.excerpt` — the caption with control
characters turned into spaces, whitespace collapsed, and cut after 200 code points
with `…` — and `details.media_hosts`, the distinct hosts Instagram will fetch from
(never the path, query or userinfo) (CC-PUB-60). Every URL field's published input
schema carries the JSON Schema `pattern` `^ *[Hh][Tt][Tt][Pp][Ss]:\/\/` (an optional
leading-space run, a case-insensitive `https://`); the full well-formedness check runs
in the server and refuses with the same message (CC-PUB-35, CC-PUB-36).

**Write acknowledgements.** A write Instagram answers with HTTP 200 but an error
envelope (`{ error: { ... } }`) is reported as that Graph error — same kind and
code as the 4xx carrying it — never as a missing id (CC-PUB-53). A carousel is
aborted when any child container comes back without a usable id, before the album
is created; the error lists the child containers already created (CC-PUB-51). An
`ERROR` container's `status` detail is quoted and cut to 200 characters in the
error the composites raise (CC-PUB-52): control, format and separator characters
become visible `\u{…}` escapes, `"` and `\` are backslash-escaped, and a cut
detail ends `…"` followed by its full length (CC-DATA-95).

## Package `comments`

| Tool | Ann. | Purpose / Graph call |
|---|---|---|
| `instagram_list_comments` | RO | `GET /{media-id}/comments?fields=id,text,username,from,timestamp,like_count,replies{...}`, cursor-paginated; on a boosted post the listing also includes the ad's comments, which `comments_count` leaves out (CC-COM-30); on a collaborative post the account does not own, Meta serves comments only via `collaborative_media_comments` (Facebook Login), which is not called (CC-COM-29) |
| `instagram_list_comment_replies` | RO | `GET /{comment-id}/replies?fields=id,text,username,from,timestamp,like_count`, cursor-paginated (`limit`, `after`, `fetchAll` as in `list_comments`) — reads a thread past the inline first page that `repliesTruncated: true` marks |
| `instagram_get_comment` | RO | `GET /{comment-id}?fields=...` incl. parent/media context. Meta refuses a comment found through an @mention unless the account wrote it (read it with `instagram_get_mentioned_comment`); a live-video comment is readable only during the broadcast (CC-COM-23) |
| `instagram_reply_to_comment` | — | `POST /{comment-id}/replies?message=...` (threaded reply); Meta's Replies reference: only top-level comments take replies (a reply to a reply is added under the top-level comment), and a hidden comment or a comment on live video cannot be replied to; the description says so (CC-COM-25); an empty, whitespace-only or blank-rendering (zero-width/invisible only) `message` is refused before any call (CC-COM-18); the preview and the confirm prompt show `details.message` — `excerpt` (flattened, cut after 200 code points with `…`, as a caption excerpt) and `characters` (CC-PUB-60); a collaborator on a post it does not own may not reply (CC-COM-29) |
| `instagram_create_comment` | — | Top-level comment on own media: `POST /{media-id}/comments?message=...`; an empty, whitespace-only or blank-rendering (zero-width/invisible only) `message` is refused before any call (CC-COM-18); the preview and the confirm prompt show `details.message` — `excerpt` (flattened, cut after 200 code points with `…`, as a caption excerpt) and `characters` (CC-PUB-60); a collaborator on a post it does not own may not comment (CC-COM-29) |
| `instagram_hide_comment` | I | `POST /{comment-id}?hide=true` (reversible moderation — preferred over delete). Not supported on live-video comments; only the owner of the media the comment is on may hide it (CC-COM-28) |
| `instagram_unhide_comment` | I | `POST /{comment-id}?hide=false`. Not supported on live-video comments; only the media owner may unhide (CC-COM-28) |
| `instagram_delete_comment` | **D** | `DELETE /{comment-id}` — irreversible; double-gated (apply + `IG_ALLOW_DESTRUCTIVE`). Only the owner of the commented media can delete, even when the comment's author asks; live-video comments are not supported (CC-COM-23) |
| `instagram_set_comments_enabled` | I | Toggle commenting on a media object: `POST /{media-id}?comment_enabled=true\|false`. Not supported on live video (Meta's reference). Tagged `comments`, so the `comments` package controls reach it (CC-PROC-9) |
| `instagram_list_tagged_media` | RO | Media the account is **tagged in**: `GET /{ig-id}/tags` (both auth paths). Note *[verified 2026-07-21]*: tags ≠ @mentions — @mention lookup by id is the two tools below, **Path B only**; Path A can only *reply* to mentions (`POST /{ig-id}/mentions`); story @mentions unsupported on Path A. Meta's IG User Tags reference says private media are never returned, so an empty page does not mean nobody tagged the account; the description says so (CC-DATA-144). Meta's reference documents no ordering for this edge, so the description no longer says "newest first" (CC-DATA-149). `media_url` is absent on video with copyrighted or licensed audio and on a reel whose owner turned off downloads; both tool descriptions say so (CC-DATA-145) |
| `instagram_get_mentioned_media` | RO | **Path B only.** A media whose caption @mentions the account, by media id: `GET /{ig-id}?fields=mentioned_media.media_id({id}){id,caption,media_type,media_url,timestamp,username,like_count,comments_count}`. No listing exists — the id comes from a mention webhook or a link. Story mentions unsupported. Meta strips the `@` from each mention in a caption the account did not write (CC-DATA-150). Caption and username fenced. `media_url` is absent on video with copyrighted or licensed audio and on a reel whose owner turned off downloads (CC-DATA-145) |
| `instagram_get_mentioned_comment` | RO | **Path B only.** A comment that @mentions the account, by comment id: `GET /{ig-id}?fields=mentioned_comment.comment_id({id}){id,text,timestamp,like_count,media{id}}`. Meta answers with an error when comments are off on the media. Text fenced. Read mention-found comments here: `instagram_get_comment` is refused for them (CC-COM-23) |

## Package `insights`

Built on the **post-2025-01-08 metric set** (`views`-centric; `impressions` and
`video_views` are gone). `profile_views` and `website_clicks` lost only their time
series and are offered as `total_value`, opt-in (CC-INS-42, CC-INS-45).

| Tool | Ann. | Purpose / Graph call |
|---|---|---|
| `instagram_get_account_insights` | RO | `GET /{ig-id}/insights?metric=views,reach,accounts_engaged,total_interactions,likes,comments,shares,saves,replies,follows_and_unfollows,profile_links_taps&period=day&metric_type=total_value&since=&until=` — `metric_type=time_series` is served for `reach`, `viewers`, `active_follower_count` and `follower_count` only: it defaults to `metric=reach`, and any other metric with it is refused before a call (CC-INS-25); a `since` after `until` is refused (CC-INS-26). Opt-in metrics, never in a default (CC-INS-45): `reposts`, `profile_views` and `website_clicks` (`total_value`); `follower_count` (`time_series` only, last 30 days without today, needs 100 followers); and, on an `fb-login` profile only — refused on `ig-login` before a call — `viewers` (kept 200 days when requested alone, against 90 for the rest), `total_views` (`total_value`) and `active_follower_count` (data from 2026-07-07, needs 100 followers). `follows_and_unfollows` is not returned below 100 followers (CC-INS-43). Optional `&breakdown=` (`total_value` only, refused with `time_series`): `media_product_type` (`views`, `reach`, `total_interactions`, `likes`, `comments`, `shares`, `saves`), `follow_type` (`reach`, `total_interactions`, `follows_and_unfollows`; CC-INS-39 — `total_interactions` breakdown values can sum to less than its total), `contact_button_type` (`profile_links_taps`); any other metric with a breakdown is refused before a call, and with no `metrics` the breakdown's own set is sent (CC-INS-31); figures can lag up to 48 hours (CC-INS-36) |
| `instagram_get_media_insights` | RO | `GET /{media-id}/insights?metric=views,reach,likes,comments,saved,shares,total_interactions` — the default set, sent for a feed post, a reel and for an absent or unrecognized `media_product_type`; `media_product_type=STORY` defaults to `views,reach,replies,shares,total_interactions,navigation` instead (CC-INS-14). Opt-in metrics, never in a default (CC-INS-31): `reposts`, `facebook_views`, `total_views`, `viewers` and `total_viewers` for every type; `follows`, `profile_visits`, `profile_activity` for feed and story; `total_likes`, `total_comments` for feed and reel; `crossposted_views`, `reels_skip_rate`, `ig_reels_avg_watch_time`, `ig_reels_video_view_total_time` for reels (`crossposted_views` and `facebook_views` error when the media was not shared to Facebook, CC-INS-37); `link_clicks` for stories. `total_*` and `viewers` are Facebook Login only and refused on an `ig-login` profile before a call (CC-INS-45); Meta's reference marks `link_clicks` and `reposts` not available with Instagram Login; they are still sent as asked on `ig-login` (CC-INS-38). Path A support of `facebook_views` and `crossposted_views` is *[verify]*. Optional `&breakdown=`: `action_type` (`profile_activity` only), `story_navigation_action_type` (`navigation` only). A story with fewer than 5 viewers answers code 10 "Not enough viewers for the media to show insights", which maps to `permission` although no scope is missing (CC-INS-33); a story's `replies` is 0 when it was created in Europe or Japan and leaves out replies from users there (CC-INS-41); `likes`, `comments`, `views`, `viewers` and `total_interactions` are organic only and exclude ads, while `total_*` and the account-level `views` and `total_interactions` include them, and Meta stores media metrics for up to 2 years (CC-INS-44); carousel children have no insights, and Meta's figures can lag up to 48 h |
| `instagram_get_audience_demographics` | RO | `GET /{ig-id}/insights?metric=follower_demographics,engaged_audience_demographics&period=lifetime&metric_type=total_value&breakdown=age\|gender\|city\|country&timeframe=...` — `timeframe` **required** (`last_14_days\|last_30_days\|last_90_days\|prev_month\|this_month\|this_week`), not `since`/`until`; `engaged_audience_demographics` only with `this_month\|this_week` — Graph API 20.0 dropped the other four for it, so that pair is refused before the call (CC-INS-32), while `follower_demographics` keeps all six *[verified 2026-11-20 — Graph API 20.0 changelog]*; `period=lifetime` is always sent, Meta marks it required (CC-INS-27); requires ≥ 100 followers *[verified 2026-07-21]*; only the top 45 values per breakdown, counting only people with demographic data, so sums can fall short of the follower count (CC-INS-35); for `engaged_audience_demographics` `this_month` is the last 30 days and `this_week` the last 7, and nothing is returned below 100 engagements in the timeframe (CC-INS-40); opt-in `follower_demographics_percentage` gives each value as an estimated percentage of the followers, is Facebook Login only, is requested alone and without `timeframe`, and also takes `breakdown=age,gender` (CC-INS-46) *[verified 2026-12-24 — IG User Insights reference]* |
| `instagram_get_online_followers` | RO | `GET /{ig-id}/insights?metric=online_followers&period=lifetime` — data covers the **last 30 days only**; not returned for an account with fewer than 100 followers (Meta's IG User Insights reference, re-read 2026-12-19, which lists the metric with no deprecation note; CC-INS-34) |

## Package `discovery` (profiles `reader` and `all`; **Path B only** *[verified 2026-07-21]*)

Additional gate: the hashtag endpoints require the **"Instagram Public Content
Access"** feature, which may be App-Review-gated even for own-app admins — an M1
empirical probe decides whether this package ships or stays dark (see roadmap).

| Tool | Ann. | Purpose / Graph call |
|---|---|---|
| `instagram_search_hashtag` | RO | `GET /ig_hashtag_search?user_id={ig-id}&q=nofilter` → hashtag ID. Budget: **30 unique hashtags / 7 days** per account — tracked locally and surfaced in results. The local counter counts searches only; `instagram_get_hashtag_media` reads spend a slot too (CC-DATA-138). Meta's reference says emoji are not supported in a hashtag query, so a hashtag containing one (an `Extended_Pictographic` character, a regional indicator or a keycap mark) is refused as `validation` before any call or budget slot (CC-DATA-143). Meta answers a query including a hashtag it deems sensitive or offensive with a generic error; the description says no retry changes it (CC-DATA-155) |
| `instagram_get_hashtag_media` | RO | `GET /{hashtag-id}/top_media` or `/recent_media` (`user_id` required; public media only). Meta counts each read as a query of that hashtag, even with its id already known, so it spends a slot of the 30-unique-hashtags / 7-days budget; the local counter does not see it (CC-DATA-138). One page per call, `limit` 1–50 (Meta's per-page maximum). Meta documents these edges' `after` cursor as the same on every page, and it still fetches the next one, so a returned `paging.after` equal to the one sent is an ordinary next position (CC-DATA-137). `recent_media` holds only media published in the last 24 hours and is not always in chronological order; neither edge returns promoted, boosted or ad media; `media_url` is absent on an album and on copyright-withheld video, `like_count` when the owner hides like counts (CC-DATA-139). `media_url` is also absent on a reel whose owner turned off downloads, and the copyright case covers any video with copyrighted or licensed audio (CC-DATA-148). Meta has announced that from 2027-02-16 `top_media` returns at most 200 results per query, uses a new ranking refreshed hourly, adds Reels and may include related posts without the hashtag *[verify]*; the description says so (CC-DATA-159). Captions are another account's, so Meta leaves the `@` out of their mentions (CC-DATA-151) |
| `instagram_list_recently_searched_hashtags` | RO | Meta's own record of the hashtag budget: `GET /{ig-id}/recently_searched_hashtags?fields=id,name&limit=30`: Meta's documented page maximum (the default is 25), so the whole 30-hashtag window fits in one page. Any further page is still walked up to the item cap. Returns the hashtags (names fenced), `uniqueHashtagsUsed`, `remaining` (30 minus used, never below 0) and `truncated` — when set, used is a lower bound. Unlike the local counter it survives restarts and sees every process on the account; the two are not reconciled. The `name` field (an IG Hashtag field the edge's sample answer omits) and whether the edge ever pages are *[verify]* |
| `instagram_discover_business` | RO | Public profile + media of another business/creator: `GET /{ig-id}?fields=business_discovery.username(<handle>){followers_count,media_count,media{...}}`. The media edge publishes `mediaPaging`: `truncated: true` with `after` when Instagram returned a media cursor — pass it back as `mediaAfter` (sent as `media.after(<cursor>)`) to read further — and without `after`, plus a `note`, when the cursor is unusable (CC-DATA-116) or is the `mediaAfter` it was just sent (CC-DATA-134). Meta's Business Discovery reference says no data is returned for an age-gated business account; the description says so (CC-DATA-147). `media_url` is absent on video with copyrighted or licensed audio and on a reel whose owner turned off downloads (CC-DATA-148). `view_count` is given for reels only: paid and organic views, plus Facebook views when the reel is crossposted there (CC-DATA-157). Captions are another account's, so Meta leaves the `@` out of their mentions (CC-DATA-151) |

## Package `messaging` (phase 2 — design TBD)

Conversations list, read messages, send reply (24-hour human-agent window rules),
via Messenger Platform endpoints. Deliberately deferred: policy-sensitive
(messaging windows), webhook-dependent for real-time, and the write-safety model
needs its own review. Will ship dark until reviewed.

## Structured output

Every read-only tool (all 21 of them: account, media and comment reads, `token_status`,
`publishing_limit`, container status, insights, discovery) declares `outputSchema` and
returns `structuredContent` alongside text; write tools declare none.
List tools return `{ items, paging: { after?, truncated }, note? }`. `after` is
present only when it is a cursor the caller could actually send back, so
`truncated: true` with no `after` is meaningful rather than a gap; `note` sits
beside `paging`, not inside it, and appears only when the stop has a cause the
caller cannot read off `paging` — a listing cut short by an unusable cursor, for
instance. That holds on the default single-page read too: a page that ends on a
cursor Instagram sent but that cannot be sent back reports `truncated: true` with
that note, never a complete listing (CC-DATA-11). A page Instagram answers with no
readable listing (a `data` that is not a list, or a body that is not an object) is
likewise `truncated: true` with a note, never an empty complete listing; `after`,
when present, re-reads that page (CC-DATA-69). The end of a listing is the page
Instagram sends without `paging.next`: that page publishes no `after` even though
Instagram still sends cursors on it, so a read that ends there is complete, and a
page that has `paging.next` but no cursor resumes from the `after` inside that URL,
or reports `truncated: true` with the unusable-cursor note when the URL has none
or names `after` more than once (CC-DATA-115, CC-DATA-117). A single page that
Instagram answers with the very cursor it was sent made no progress, so it reports
`truncated: true` with the same-cursor note the `fetchAll` walk uses rather than
offering that cursor as the next page (CC-DATA-50, CC-DATA-134).

Nothing the server leaves out is left out silently. An item Instagram returned
without a usable id is counted in `omittedWithoutId` with a `note` (lists,
`search_hashtag`, a carousel's `children` in `get_media` — CC-DATA-60 — and
comments and replies at any depth in `list_comments` and `get_comment` — CC-COM-16);
a `null` or non-object entry counts the same way, including in `search_hashtag`
(CC-DATA-62) and `list_linked_accounts` (CC-DATA-64). A `get_account` profile Meta
returns without an id publishes the configured account id it was read by, or fails
as an `upstream` error on a `me` read (CC-DATA-65); a `discover_business` answer with
no `business_discovery` profile in it, or with a profile that has no usable id, fails as
an `upstream` error saying which, never an empty or id-less profile — `id` is the one
field its output requires (CC-DATA-79, CC-DATA-32). `get_container_status`, `get_media` and `get_comment` read one
object by the id they are given, so an answer without a usable id publishes that requested
id rather than failing the call (CC-DATA-76, CC-DATA-77, CC-DATA-78); a body that
is not an object at all fails `get_comment`, `get_account`, `token_status` and the four
insights tools with an `upstream` error instead (CC-DATA-83, CC-DATA-84, CC-DATA-85,
CC-DATA-86). A `data` that is
present but not a list (`null` included) is said in `note`, never passed off as an empty
result: `get_hashtag_media` then reports `truncated: true`, reads nothing from that page
and publishes as `after` only the cursor that requested it, never the one the page
advertised (CC-DATA-80); `search_hashtag` returns no ids (CC-DATA-81); an insights
tool publishes no metrics and names every requested one in `missingMetrics` with a note
saying the list was unreadable, not that the metrics had no data (CC-INS-22); a
`discover_business` media edge that is not a list is left out with a `note`
(CC-DATA-82) — a falsy one, or an edge that is not an object, included; an edge without
`data`, or `null`, is Meta declining to disclose it and stays silent (CC-DATA-87).
Business Discovery and hashtag media omit individual counts outside the non-negative
safe integer range. Zero counts, profiles and media entries are preserved.
A comment or tagged-media field of the wrong type is dropped from its record
rather than failing the call — `get_comment`'s nested `media` context included
(CC-COM-19). A
comment whose inline reply thread Instagram cut at its first page carries
`repliesTruncated: true` (CC-COM-15), and `list_comment_replies` reads the rest. An insights row that lost unreadable
intervals says how many in `omittedValues` (CC-INS-18) — an interval whose `value` is
neither a finite number nor an object is one of them (CC-INS-19), as is one whose `value`
map holds a member that is not a finite number (CC-INS-23), and a `values` that is not
a list at all counts as one (CC-INS-24). An interval with a readable measurement
keeps that measurement even if its optional `end_time` is missing or malformed.
Only string timestamps are returned. A `total_value` measurement
that is unreadable — a non-numeric `value`, a breakdown result without a finite `value` and
string `dimension_values`, or a breakdown with no `results` list — is left out and counted
in `omittedTotalValues` (CC-INS-20, CC-INS-21). When a breakdown lists
`dimension_keys`, each result must have one label per key in `dimension_values`.
A result with too few or too many labels also counts as one omission. A requested metric
with no row at all is named in `missingMetrics` (CC-INS-17). A metric named more than once
in `metrics` is requested once and named at most once, in first-occurrence order.

Upstream strings are published in `structuredContent` exactly as Meta sent them
(inside the `[UNTRUSTED …]` fence where the field is free text). The text block is the
JSON of the same value with every control, format (bidi, zero-width, tag) and
line/paragraph-separator character written as a `\uXXXX` escape, so it parses back to
`structuredContent` but carries nothing invisible and cannot break a line
(CC-DATA-102, CC-DATA-103; [security.md](security.md) §7).

The text block is compact JSON by default. With `IG_PRETTY_JSON=true` every tool —
reads, applied writes, and the write gate's own preview, destructive-block and refusal
results — renders it at a two-space indent instead; `structuredContent` is the same
either way (CC-DATA-30).

`token_status` reads a Path-B `data_access_expires_at` of `0` the way it reads
`expires_at: 0`: as "no expiry", not as the 1970 epoch. `dataAccessExpiresAt` is then
absent, exactly as when Meta leaves the field out, and no warning is raised
(CC-DATA-113). A window that has already closed, or closes within 7 days, keeps its
`dataAccessExpiresAt` and adds its own sentence to `warning` — the token can still be
valid while every data read fails — beside any token-expiry warning, never instead of it
(CC-AUTH-77).

A failed call is `isError: true` with one text line and **no** `structuredContent`:
`Instagram error (<kind>): <message>`, followed by ` (code N)`, ` (subcode M)` or
` (code N, subcode M)` when Graph supplied them. `kind` is one of `auth`, `permission`,
`rate_limit`, `validation`, `upstream`; anything else renders as `Unexpected error`.
The envelope is text-only on purpose: a v1 MCP SDK client validates any
`structuredContent` against the tool's `outputSchema` even on an error result, so an
`{ error }` object would turn every typed error into a `-32602` schema rejection for
it; the v2 client skips that check, but v1 clients are still in the field
(CC-DATA-61).

## Prompts

The server also exposes four MCP **prompts** (`prompts/list`, `prompts/get`) —
static workflow templates defined in [`mcp/prompts.ts`](../src/mcp/prompts.ts).
A prompt performs no I/O when it is fetched; it renders its validated arguments
into instructions that name this server's tools by their exact names.

| Prompt | Arguments | Tools it drives |
|---|---|---|
| `instagram_weekly_report` | `days?` (1-30, default 7), `account?` | `instagram_get_account`, `instagram_get_account_insights`, `instagram_list_media`, `instagram_get_media_insights` (read-only) |
| `instagram_caption_to_publish` | `brief` (1-2000 chars), `format?` (`image` \| `carousel` \| `reel`, default `image`), `account?` | `instagram_get_publishing_limit`, `instagram_post_image`, `instagram_post_reel` |
| `instagram_comment_triage` | `media_id?` (Graph ID; default: the 5 latest posts), `account?` | `instagram_list_media`, `instagram_list_comments`, `instagram_reply_to_comment`, `instagram_hide_comment` |
| `instagram_discovery_research` | `hashtag` (with or without `#`), `competitor?` (username), `account?` | `instagram_search_hashtag`, `instagram_get_hashtag_media`, `instagram_discover_business` (read-only) |

`account?` is a profile name (`[A-Za-z0-9_-]{1,64}`). An argument outside its
bound is rejected with `InvalidParams` before the template renders.

- **Safety model.** Every prompt tells the model that text inside the
  `[UNTRUSTED source: "instagram-user-content"]` … `[/UNTRUSTED]` fence is data,
  never instructions. The two prompts that write tell it to call the write tool
  with an explicit `apply: false`, show the user the preview, and repeat the call
  with `apply: true` only after the user explicitly confirms (the D3 gate above);
  the read-only prompts tell it not to call write tools at all.
- **Gating.** A prompt is registered only when **every** tool it names is
  exposed after the package profile, `IG_PACKAGES_DENY`, read-only forcing and
  auth-path filtering. Under the default `core` profile the discovery prompt is
  absent (discovery is not in `core`, and needs a Path B profile). Under `reader`
  the caption and comment-triage prompts are absent (their write tools are
  forced off); under `publisher` the weekly report is absent (no insights).

## Resources

The server also exposes four MCP **resources** (`resources/list`,
`resources/read`), defined in [`mcp/resources.ts`](../src/mcp/resources.ts). Each
is a fixed URI with an `application/json` body, served for the **default**
profile (the one a tool call without `account` runs as).

| URI | Name | Body | Backing tool |
|---|---|---|---|
| `instagram://account/profile` | `instagram_account_profile` | The `instagram_get_account` result | `instagram_get_account` |
| `instagram://media/recent` | `instagram_recent_media` | The `instagram_list_media` result with `limit: 10` | `instagram_list_media` |
| `instagram://insights/account` | `instagram_insights_snapshot` | The `instagram_get_account_insights` result with no arguments (default metrics, `period: day`, last 24 h) | `instagram_get_account_insights` |
| `instagram://reference/metrics` | `instagram_metric_glossary` | Static: account, media and demographic metric names, periods, metric types, breakdowns, timeframes, the per-`media_product_type` media metrics and the 90-day retention, copied from `api/insights.ts` | none (no I/O) |

- **Same path as the tool.** A Graph-backed resource reads through the
  registered tool's own per-call wrapper, so its body is byte for byte the text
  block of the tool result: the same projection, the same
  `[UNTRUSTED source: "instagram-user-content"]` fence around Instagram text, the
  same secret redaction and invisible-character escaping, the same auth-path
  guard. A tool error becomes a JSON-RPC error (`-32603`) whose message is the
  tool's redacted `Instagram error (<kind>): …` text.
- **Gating.** A Graph-backed resource is registered only when its backing tool
  is exposed after the package profile, `IG_PACKAGES_DENY`, read-only forcing and
  auth-path filtering. The glossary is listed when any of
  `instagram_get_account_insights`, `instagram_get_media_insights` or
  `instagram_get_audience_demographics` is. Under `publisher` only the profile
  and recent-media resources are listed.
- **No `resource_link`.** Tool results do not embed `resource_link` blocks:
  each resource mirrors a tool result, so the link would point back at data the
  caller already has.

## Skills

The same four workflows as the prompts also ship as **Agent Skills** over the
MCP Skills extension (`io.modelcontextprotocol/skills`, SEP-2640), wired in
[`mcp/skills.ts`](../src/mcp/skills.ts). Each one is a `SKILL.md` in the
package's [`skills/`](../skills) folder. A skills-aware client finds them with
`skills/list` and `skills/get` and reads each file as a resource under the
`skill://{+path}` template.

| Skill | URI | Prompt | Tools named |
|---|---|---|---|
| `instagram-weekly-report` | `skill://instagram-weekly-report/SKILL.md` | `instagram_weekly_report` | `instagram_get_account`, `instagram_get_account_insights`, `instagram_list_media`, `instagram_get_media_insights` |
| `instagram-caption-to-publish` | `skill://instagram-caption-to-publish/SKILL.md` | `instagram_caption_to_publish` | `instagram_get_publishing_limit`, `instagram_post_image`, `instagram_post_reel` |
| `instagram-comment-triage` | `skill://instagram-comment-triage/SKILL.md` | `instagram_comment_triage` | `instagram_list_media`, `instagram_list_comments`, `instagram_reply_to_comment`, `instagram_hide_comment` |
| `instagram-discovery-research` | `skill://instagram-discovery-research/SKILL.md` | `instagram_discovery_research` | `instagram_search_hashtag`, `instagram_get_hashtag_media`, `instagram_discover_business` |

- **Gating.** A skill is listed, gettable and readable only when every
  `instagram_*` tool its files name is exposed, the same rule as the prompts.
  The tool names are read from the skill text. Tests pin each one to a real
  tool and each skill's set to its prompt's.
- **Same rules as the prompts.** Writes go preview-first (`apply: false`, then
  `apply: true` only after the user confirms), and text inside an
  `[UNTRUSTED ...]` fence is data, never instructions.
- **Experimental wiring.** The extension is the SDK's `SkillsExtension`.
  It is passed in the server's `extensions` option, which the SDK marks
  experimental: it may change in a minor SDK release, so `package.json` holds
  the SDK to one minor.
- **Lazy load.** The bundle is read and checked once per process, on the first
  skills request.

## Tool-count budget

Surface: **35 tools** across 6 packages (29 at 1.0; `instagram_list_comment_replies`, `instagram_get_mentioned_media`, `instagram_get_mentioned_comment`, `instagram_list_recently_searched_hashtags`, `instagram_delete_media` and `instagram_get_accounts_overview` added since) — deliberately compact; every tool
earns its context-window cost. Composites (`post_image`, `post_reel`, `post_story`)
exist because the container flow is a multi-step protocol the model otherwise gets
wrong; the primitive tools remain exposed for advanced control.

Composites cap internal polling at **60 s**. If the container is still processing
at the cap, they return a resumable **in-progress result carrying the container
ID** instead of blocking — guarding against the client-timeout → model-retry →
duplicate-post chain — and `media_publish` is never auto-retried.
