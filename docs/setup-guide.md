# Setup Guide

> Operator onboarding, end to end: from a Meta app to a working MCP server.
> This guide is the practical companion to the design docs — [auth.md](auth.md)
> explains the two auth paths in depth, [tools.md](tools.md) is the tool catalog,
> and [operations.md](operations.md) covers rate limits and errors. Facts here
> reflect the Instagram Platform (Graph API **v25.0**) as of 2026-07.

Everything you configure is done once. Budget ~20 minutes for a first-time setup;
most of it is clicking through the Meta App Dashboard.

## 0. The one constraint to internalize first

**Instagram ingests media by public URL.** When you publish, you pass an
`image_url` / `video_url` and **Meta's servers fetch it** — this server never
uploads local bytes and never fetches the URL itself (SSRF policy,
[security.md](security.md) §3). Consequences:

- The URL must be **publicly reachable by Meta's crawlers** — no localhost, no
  `file://`, no auth-walled or IP-allowlisted origins, no links that only work
  from your machine.
- v1 accepts **URLs only**. Publishing a local file means hosting it somewhere
  public first (your own bucket/CDN). Use a validity window of **≥ 1 h** for
  pre-signed URLs — the container fetch and any retry must land inside it.
- A preview **cannot** prove reachability (the server never touches the URL);
  reachability is only proven when Meta fetches it at container creation. A bad
  URL surfaces as a container `ERROR` — see [troubleshooting.md](troubleshooting.md).

## 1. Prerequisites: a professional account

The Instagram Platform API serves **professional accounts only** (Business or
Creator). A personal account must be converted first, inside the Instagram app
(Settings → Account type). The old Basic Display API (personal, read-only) was
shut down 2024-12-04 and has no replacement — there is no workaround, and this
server does not attempt one.

| Auth path | Facebook Page required? |
|---|---|
| **A — Instagram Login** (`ig-login`) | **No.** Just the IG professional account. |
| **B — Facebook Login** (`fb-login`) | **Yes.** The IG account must be linked to a Facebook Page you administer. |

**A new Meta app can only use Path B.** Meta's
[migration guide](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide)
says "Newly created apps can't set up the Instagram API with Instagram Login."
An app that already has it keeps working, with no end date announced *[verified
2026-12-30]*. Meta recommends the Instagram API with Unified Login for new
integrations; this server does not support it yet.

Decide the path now (§6) — it shapes the rest of the setup.

## 2. Create a Meta app

1. Go to **developers.facebook.com → My Apps → Create App**.
2. Choose the **Business** app type. **The type is permanent** — it cannot be
   changed later, and both auth paths need Business.
3. Give it a name and create it. Note the **App ID** and **App Secret**
   (App Dashboard → App settings → Basic). The secret is a credential — treat it
   like a password ([security.md](security.md) §2).

Three of Meta's rules apply to your app even when you are its only user:

- **The name** must not include "Instagram", "IG", "Insta", "Facebook" or "FB".
- **A public privacy-policy URL is required** (Platform Terms §4.a), and the
  policy must say how a person can ask for their data to be deleted (§4.b). It
  is your app's policy, so a link to this project's
  [privacy.md](privacy.md) does not replace it.
- **Unused access can be withdrawn.** Meta may suspend a permission or feature
  the app has not used within 28 days (Platform Terms §7.e.iii), and a
  permission unused for 90 days must be granted again. If a tool starts failing
  with a permission error after a quiet period, check the app in the dashboard
  and run `login` again.

## 3. Add the Instagram product

In the app's left nav, **Add Product → Instagram → Set up**, then configure the
half that matches your path:

- **Path A** (only an app that already has it; §1) — configure **"Instagram API
  with Instagram login"** (Business Login for Instagram). Under its settings, add the OAuth **redirect URI** you will use
  for `login` (default `http://127.0.0.1:8723/callback`, see §5).
- **Path B** — configure **Facebook Login** and the **Instagram** product; make
  sure the IG professional account is linked to a Facebook Page you administer,
  and (for a never-expiring token) claim the app into a Business portfolio and
  assign the Page + IG account as system-user assets (see [auth.md](auth.md) §1).

> **Path B hardening:** enable **App settings → Advanced → Require App Secret**.
> Every `graph.facebook.com` call then carries an `appsecret_proof`
> (HMAC-SHA256), so a stolen bare token is useless. This server computes the
> proof automatically on Path B; `appsecret_proof` is **not supported** on
> `graph.instagram.com` (Path A), by design.

## 4. Development vs Live app mode

New apps start in **Development mode** — and for a **solo operator that is fine**.

- With **Standard Access** (the default), every permission this server uses works
  for a person who holds a **role on the app** (admin / developer / tester)
  operating **their own** assets. If you are the app admin and the account owner,
  you need **no App Review and no Business Verification**.
- **Development-mode apps may face lower rate limits** and can only act on app
  roles/testers — which is exactly the single-operator model here. You do **not**
  need to flip the app to Live for personal use.
- **Advanced Access** (serving third parties) and full App Review are permanently
  out of scope for this server.
- **One exception — discovery:** the hashtag-search endpoints require the
  **"Instagram Public Content Access"** feature, which may be App-Review-gated
  even for your own app. Until it is granted, the `discovery` package stays dark.
  Everything else works without review.

The `doctor` command prints a reminder to check Development vs Live in the App
Dashboard, because token introspection does not expose the app mode (§6).

## 5. Required scopes

Request exactly the scopes the server needs — over-granted scopes are flagged by
`doctor` (Path B, where `debug_token` reports the grant) so you can trim them. The `login` CLI requests these defaults per path
(override with `--scopes`):

> **Messaging scopes are deliberately not in either list.** Both paths support one
> (`instagram_business_manage_messages` on Path A, `instagram_manage_messages` on
> Path B), but no tool in this server calls a messaging endpoint — M6 messaging is
> DEFER ([messaging.md](messaging.md)) — and DM access is on the short list of
> permissions Meta will not approve for an unpublished app. Add it explicitly with
> `login --scopes=...` if you are preparing for one.

**Path A — `ig-login`** (granular, post-Dec-2024 names):

- `instagram_business_basic`
- `instagram_business_content_publish`
- `instagram_business_manage_comments`
- `instagram_business_manage_insights`

**Path B — `fb-login`** (classic names + Page plumbing):

- `instagram_basic`
- `instagram_content_publish`
- `instagram_manage_comments`
- `instagram_manage_insights`
- `instagram_manage_contents` *(used only by `instagram_delete_media`)*
- `pages_show_list`
- `pages_read_engagement`
- `business_management` *(system-user / Business-portfolio setups)*

## 6. Choosing an auth path

Both paths reach the **same** IG professional account; pick by your situation.

| Situation | Path |
|---|---|
| A Meta app created now | **B (`fb-login`)** — new apps cannot set up Path A (§1) |
| No Facebook presence, and an app that already has Instagram Login | **A (`ig-login`)** — simplest setup |
| Existing Business Manager / `facebook-mcp` user | **B (`fb-login`)** — one app for both, never-expiring system-user token |
| Needs **hashtag search / business discovery** | **B (`fb-login`)** — those are **Path-B-only**, and additionally need "Instagram Public Content Access" |

Both paths put their token in the **same** variable, `IG_ACCESS_TOKEN` — the path
only decides which host it is sent to and whether an `appsecret_proof` HMAC is
attached. The path is inferred as `fb-login` when both `IG_APP_ID` and
`IG_APP_SECRET` are set, otherwise `ig-login`; set `IG_AUTH_MODE` explicitly to
override. Once `login` or `refresh` has run, the env file also carries the path
as `IG_AUTH_PATH`, and that spelling wins when both are set — so an
`IG_AUTH_MODE` passed by the MCP client no longer overrides it; set `IG_AUTH_PATH`
instead, or re-run `login` with the path you want. Capability differences (e.g.
discovery tools are hidden on Path A) are handled automatically: tools that a path
cannot serve are not registered for that profile.

## 7. Get a long-lived token, two ways

You need a **long-lived** token (Path A: ~60 days; Path B: 60 days, or
never-expiring for a system-user token). Either let the CLI do the OAuth dance, or
mint one by hand.

### (a) The built-in `login` CLI (recommended)

`login` runs the browser OAuth flow and **persists** a long-lived token to the
XDG/APPDATA env file (`chmod 0600` on POSIX) — or, when `IG_ENV_FILE` is set, to
the absolute file it names (a leading `~` is the home directory; a relative name stops the server at start-up), the only one the server then reads. It needs a **registered Meta app**
(App ID + Secret) and a redirect URI whitelisted in the app's OAuth settings —
there is no offline login.

```bash
# Path A (Instagram Login)
npx instagram-mcp-ai login --path ig \
  --app-id <APP_ID> --app-secret <APP_SECRET>

# Path B (Facebook Login)
npx instagram-mcp-ai login --path fb \
  --app-id <APP_ID> --app-secret <APP_SECRET>
```

What happens: the command **prints an authorization URL to stderr** — open it in a
browser, approve the scopes, and the loopback redirect
(`http://127.0.0.1:8723/callback` by default) captures the code. The CLI then does
both token exchanges and writes the long-lived token. **No token or secret is ever
printed.**

Useful flags (`login --help` for the full list):

| Flag | Purpose |
|---|---|
| `--path <ig\|fb>` | Auth path. **Required.** |
| `--app-id` / `--app-secret` | App credentials (or env `IG_APP_ID` / `IG_APP_SECRET`). |
| `--redirect-uri <uri>` | OAuth redirect (default `http://127.0.0.1:8723/callback`) — must match an entry whitelisted in the app **literally**: Meta treats `127.0.0.1` and `localhost` as different entries. It must be an `http://` URI on `127.0.0.1` or `[::1]` (`localhost` counts as `127.0.0.1`): `login` captures the redirect with a plain HTTP listener, so an `https://` or custom-scheme URI is refused with exit code 2 before the authorize URL is printed. |
| `--account-id <id>` | Pre-set the IG professional-account id to store (otherwise Path A stores the `user_id` its code exchange returns, and Path B stores none). |
| `--profile <name>` | Which account profile to write (default `default`); letters, digits, `_`, `.` and `-` only — any other name, or an empty one, is refused with exit code 2. |
| `--scopes <list>` | Override the per-path scope defaults with a comma- or space-separated list (quote a list that has spaces). On `--path ig` the set must include `instagram_business_basic` (Meta issues and refreshes the long-lived token only with it), and the names Meta retired on 2025-01-27 (`business_basic`, `business_content_publish`, `business_manage_messages`, `business_manage_comments`) are refused with their replacements; both refusals exit 2 before anything is opened. |
| `--hide-fb-login` | Path `ig` only: send `enable_fb_login=false`, so the Instagram login page does not offer "Log in with Facebook". Refused with exit code 2 on `--path fb`. |

The long flags also take the inline form (`--path=ig`), and the path may be given
as a bare word (`login ig`). Anything else on the line is refused with exit code 2
and the help text — `login: unknown argument '--scope' (did you mean --scopes?)` —
before any request is made, so a mistyped flag can never run the flow with the
defaults.

Then refresh before expiry with `npx instagram-mcp-ai refresh` (see
[operations.md](operations.md) and [stability.md](stability.md)).

### (b) Manually via Graph API Explorer / the App Dashboard

If you prefer to mint a token by hand (e.g. a system-user token that never
expires):

- **Path B, system-user (never-expiring):** App Dashboard / Business settings →
  create an **admin system user**, assign the Page + IG account as assets, and
  **Generate Token** with the Path-B scopes from §5. Put it in
  `IG_ACCESS_TOKEN`. This survives password changes and needs no browser
  re-auth.
- **Path B, user token:** in the **Graph API Explorer**, select your app and the
  Path-B scopes, generate a user token, then exchange it for a long-lived one
  (`fb_exchange_token`). Put the long-lived token in `IG_ACCESS_TOKEN`.
- **Path A:** generate a short-lived token in the Instagram login flow, then
  exchange it for a long-lived one (`ig_exchange_token`). Put it in
  `IG_ACCESS_TOKEN`.

> Path A has no `debug_token`, so `instagram_token_status` and `doctor` report the
> expiry `login` / `refresh` recorded in the env file beside the token. A token
> pasted by hand has no such record, and its expiry is reported as **unknown**
> (they never invent a date); a record written for a different token — one it
> no longer fingerprints, or one that reached the server from a different source
> than the token — is ignored, so that expiry is **unknown** too; `doctor` only
> warns about a recorded expiry that has lapsed. On Path B the expiry comes from
> `debug_token`.

## 8. Verify with `doctor`

Before wiring the server into a client, run the health check against your active
profile:

```bash
npx instagram-mcp-ai doctor
```

`doctor` reports (redacted — never a secret):

1. **Configuration** — profile, auth path, transport, write mode, destructive
   flag, write-journal path and state, active packages, refresh window.
2. **Token & authentication** — Path B introspects via `debug_token` (validity,
   scopes, expiry); Path A has no `debug_token`, so validity is proven by the
   reachability check.
3. **Reachability** — one cheap `GET /{ig-id}` (`GET /me` when `IG_ACCOUNT_ID` is
   unset) that resolves your account.
4. **Meta app mode** — a reminder to confirm Development vs Live in the Dashboard
   (not exposed by introspection).

Exit code **0** = healthy; **non-zero** = the token is invalid/expired or the
reachability call failed. Near-expiry is a **warning**, not a failure. If a check
fails, fix the reported issue and re-run — [troubleshooting.md](troubleshooting.md)
maps every failure to a cause and a fix.

## 9. Configure the server

### Via environment variables

The full catalog is [.env.example](../.env.example) (canonical:
[architecture.md](architecture.md) §12). The minimum per path:

```bash
# Path A — Instagram Login (token only)
IG_ACCESS_TOKEN=<long-lived ig-login token>
IG_ACCOUNT_ID=<ig professional-account id>   # optional: calls address `me` without it

# Path B — Facebook Login (same token var; app id/secret select the path and
# supply appsecret_proof + refresh)
IG_ACCESS_TOKEN=<page / system-user token>
IG_ACCOUNT_ID=<ig professional-account id>
IG_APP_ID=<meta app id>
IG_APP_SECRET=<meta app secret>
```

Other knobs you may want early: `IG_TOOL_PACKAGES` (package selection —
default `core`; use `reader` or `all` to enable `discovery`), `IG_WRITE_MODE`
(`preview` default — writes are previewed unless `apply:true`),
`IG_ALLOW_DESTRUCTIVE` (second gate for `delete_comment`), and `IG_TRANSPORT`
(`stdio` default, `http` opt-in and loopback-only). Tiers are laid out in
[stability.md](stability.md).

### Via an MCP client

Add the server to your client config (`claude_desktop_config.json` / `.mcp.json`).
The token/secret env vars passed here **always win** over the XDG env file
(`override: false` on file load).

**Path A — Instagram Login (token only):**

```jsonc
// claude_desktop_config.json / .mcp.json
{
  "mcpServers": {
    "instagram": {
      "command": "npx",
      "args": ["-y", "instagram-mcp-ai"],
      "env": {
        "IG_ACCESS_TOKEN": "<long-lived token>",
        "IG_ACCOUNT_ID": "<ig professional account id>"
      }
    }
  }
}
```

**Path B — Facebook Login (discovery-capable):**

```jsonc
{
  "mcpServers": {
    "instagram": {
      "command": "npx",
      "args": ["-y", "instagram-mcp-ai"],
      "env": {
        "IG_ACCESS_TOKEN": "<page / system-user token>",
        "IG_ACCOUNT_ID": "<ig professional account id>",
        "IG_APP_ID": "<meta app id>",
        "IG_APP_SECRET": "<meta app secret>",
        "IG_TOOL_PACKAGES": "all"
      }
    }
  }
}
```

> **Token-in-`env` vs auto-refresh:** a token injected through the client `env`
> is static — the server cannot rotate it in place (the D2 persistence gate,
> [auth.md](auth.md) §3), and it never auto-refreshes any token. To rotate, run
> `refresh` so it rewrites the **XDG env file**, and omit the token from the client
> `env`. See [stability.md](stability.md).

Restart the client, and the Instagram tools appear. Reads are safe to try first
(`instagram_get_account`, `instagram_list_media`); writes preview by default.
