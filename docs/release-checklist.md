# Release Checklist

Ordered steps to cut a release of `instagram-mcp-ai` across all **four** distribution
channels. `package.json` is the **single source of truth** for the version; every
other version copy is derived from it and kept in lockstep by the drift test in
[`test/release/version-consistency.test.ts`](../test/release/version-consistency.test.ts).

| # | Channel | Manifest | Installed from |
|---|---|---|---|
| 1 | npm | `package.json` | `npx instagram-mcp-ai` |
| 2 | MCP registry | `server.json` | registry entry `io.github.IvanBBaev/instagram-mcp-ai` |
| 3 | MCPB bundle | `manifest.json` | `.mcpb` attached to the GitHub Release (Claude Desktop) |
| 4 | Claude Code plugin | `plugins/instagram-mcp-ai/.claude-plugin/plugin.json` | the git repo / a plugin marketplace |

The Claude Code plugin does **not** ship in the npm tarball (`files` in
`package.json` is an allowlist and deliberately omits `.claude-plugin/` and
`plugins/`). It is
installed from git and launches the server via `npx instagram-mcp-ai@<version>`,
so the plugin manifest pins the npm version it serves — the drift test asserts
that pin as well.

## Reality check — two channels of four have shipped, one is in review

As of 2026-12-25:

- **npm — published.** `instagram-mcp-ai@0.8.0` is `latest`, with build provenance,
  published by `.github/workflows/release.yml` from the `v0.8.0` GitHub Release
  (run `38320610715`). `0.7.0` (2026-08-25) was the first publish and claimed the name. Note that the roadmap's M0 item "reserve the npm name by
  publishing a `0.0.1` stub" was never carried out and is now moot: the first
  thing published was the real package, not a stub.
- **MCP registry —** no `server.json` has been submitted.
- **MCPB — attached.** `instagram-mcp-ai-0.8.0.mcpb` (sha256
  `434f77e71f16c07e82707215b90e12137bc98b3c3d077d2dc8e7b85aa8ffdc82`) was built with
  `scripts/build-mcpb.sh` and uploaded to the `v0.8.0` GitHub Release on 2026-11-14.
  It has not yet been installed inside Claude Desktop (INSTALL).
- **Claude Code plugin —** the manifest exists in-tree and its `npx` pin now
  resolves against a real package. The repo is its own marketplace, and the owner
  submitted the plugin to Anthropic's directory on 2026-11-19
  (`claude plugin validate --strict` clean); the listing awaits Anthropic's review.

Tags `v0.7.0` and `v0.8.0` are cut, each with a dated `CHANGELOG.md` section. The
npm lane below has been exercised twice, end to end, and the MCPB step once; the
directory submission has been made; the registry step has not.

## 1.0.0 cut readiness — pass of 2026-12-25

A pass over every step below for the `1.0.0` cut, at `e8c0dba`
(`0.8.0` plus `[Unreleased]`), with the version bump rehearsed in a throwaway
clone. In this repo nothing was bumped or tagged, and nothing was published.
`1.0.0` is the field-validated release ([roadmap.md](roadmap.md), release
target), so a step that needs the live platform is a blocker, not a formality.

| Step | State | Evidence or blocker |
|---|---|---|
| 1 Quality gate | green | `npm run check` passes locally: 2951/2951 tests, 100% on all four coverage axes. CI run `51700242537` on `e8c0dba` is green, after a rerun of one macOS job that never got a runner. No open CodeQL alerts. |
| 2 Advisories | green | `npm audit --omit=dev`: 0 vulnerabilities. |
| 3 Live validation | **blocked — live** | No probe has ever run against Meta (E2, E3, E4, AUTH-LIVE, INS-LIVE). M1–M4 stay PARTIAL. |
| 4–5 Version bump | rehearsed, not done | In the clone at `1.0.0`: 2950/2951 tests with the six manifest copies bumped. The one failure was `SERVER_VERSION` in `src/index.ts`, which step 5 did not list then; with it bumped, its test file passes (64/64). `npm publish --dry-run` succeeds (145 files, 486.5 kB). `server.json` validates against the registry schema. |
| 6 Changelog | ready | `[Unreleased]` holds every user-facing change since `0.8.0`; one entry (`userTags`, CC-PUB-61) is breaking under [stability.md](stability.md) §1 and must ship in `1.0.0` itself. |
| 7–8 Tag, npm | **[human]** | Not started. `0.8.0` is `latest` on npm. |
| 9–11 Registry, MCPB, plugin listing | **[human]** | Step 10 done for 0.8.0 (2026-11-14: bundle attached to the `v0.8.0` release); the rehearsed `1.0.0` bundle builds, validates and starts, reporting `1.0.0` and 27 tools on Path A with `all`. Step 11 submitted 2026-11-19 (directory review pending, R8). Step 9 waits on the owner's registry login (R5). |
| 12 Install tests | **partial — human** | 2026-10-31, in fresh `node:22`/`node:24` containers: the published `0.8.0` via `npx`, the HEAD tarball and the unzipped MCPB bundle (no network) all answer `initialize` + `tools/list`. The plugin installs from the GitHub marketplace into an empty Claude Code config. 2026-11-08, in a fresh `node:22` container: Claude Code stored a dummy token through `claude plugin configure` and started the plugin's server with it (`claude mcp list`: connected); the same run on macOS stored the token in its own login keychain item and connected too. Still open: the MCPB inside Claude Desktop and the registry entry (INSTALL). |
| Stability promise | decided | [stability.md](stability.md) §4: the tool surface is ready to bind. On 2026-10-31 the owner decided that `1.0.0` also binds the `IG_*` variables, the CLI surface and profile membership, and that a Graph-version move is classified by its effect on the surface, with Meta-side retirements as a named minor. |
| Gate D sign-off | done | T-04 (D1–D3) signed off on 2026-10-30. |

**Verdict: not cuttable yet.** What stands between this tree and `1.0.0`: the live
runs and the fixes they surface, and the owner's go-ahead for the outward steps
7–11.

## Legend

- **[human]** — an irreversible outward action that a person must take
  deliberately. Publishing to npm or the MCP registry cannot be undone (npm
  unpublish is time-boxed and registry entries are public immediately), and a
  git tag that has been pushed is effectively permanent. Automation may prepare
  these steps but must never trigger them unattended.
- **[blocked — live]** — needs real Instagram credentials and a live
  professional account; cannot be completed offline.
- everything unmarked runs offline today against mocks and fixtures.

## Pre-flight (offline, runnable now)

1. **Quality gate green.** Run `npm run check`. It is the full gate:
   `lint → format:check → build → test:corpus → coverage → audit`.
   - `test:corpus` is the floor under everything below it: it asserts that every
     test source under `test/` was compiled and that the glob `npm test` hands to
     `node --test` reaches each one. A glob matching nothing is not an error —
     node exits 0 having run zero tests, and before 2026-09-23 c8 then measured
     zero statements of zero files and cleared all four thresholds, so the whole
     gate (and with it `prepublishOnly`) passed a tree in which nothing ran. The
     guard runs outside c8, by design; `--all` in the `coverage` script is the
     second, independent channel. See CC-PROC-164.
   - `coverage` runs the whole suite under c8 with `--check-coverage` and the
     thresholds pinned in the `coverage` script; a coverage regression fails the
     gate rather than merely reporting one. All four thresholds are **100**
     (statements, branches, functions, lines) and the tree currently meets them
     — `src/`, `bin/` and the `test/helpers/` seams alike. The handful of arms
     that provably cannot execute (a `noUncheckedIndexedAccess` fallback behind a
     regex that always captures, a `DROP` sentinel the root walk cannot return,
     the preload's non-string-URL arms) carry `/* c8 ignore start … stop */` with
     the reason written out, so "100" means *examined*, not *skipped*. Raising
     new code past this gate means writing the test, not lowering the number.
   - `audit` is `npm audit --audit-level=high --omit=dev` — a hard gate on the
     dependency tree consumers actually install. Dev-only advisories are surfaced
     by `npm run audit:dev` (informational; CI runs it with `continue-on-error`)
     because they never reach a consumer of the published package.
   - The version-consistency drift test must pass; it covers all four channels.
   - Confirm the CI matrix (Node 22/24 × ubuntu/macOS/Windows) plus the coverage,
     audit and CodeQL jobs are green on the release commit.
2. **Review outstanding advisories.** `npm audit --omit=dev` must report zero
   advisories in the runtime tree. Anything below the `high` gate threshold does
   not fail the build, so read the output rather than trusting the exit code, and
   do not publish with an advisory outstanding when a fix is available. (The
   **moderate** path-traversal advisory in `@hono/node-server`, reached
   transitively through `@modelcontextprotocol/sdk`, was cleared before `0.7.0`
   by refreshing `package-lock.json` onto `@modelcontextprotocol/sdk@1.30.0`. Since
   the SDK v2 migration on 2026-10-10 the same package arrives through
   `@modelcontextprotocol/node`; `npm audit --omit=dev` reported zero advisories on
   that tree the same day.)
3. **Live validation of the tool surface. [blocked — live]** The read path,
   publishing/moderation, and OAuth login have still never been exercised
   end-to-end against a real professional account (see the Lane E live protocols in
   [corner-cases.md](corner-cases.md) §9). This did not block `0.7.0` — the release
   notes say plainly that what is proven is behaviour against recorded Graph
   shapes — but it is what stands between the current `0.x` and a `1.0.0` that
   claims field validation. Do not let a release imply otherwise.

## Version bump (single source of truth = `package.json`)

4. **Bump the version in `package.json`.** Choose the semver increment from the
   nature of the changes (tool rename = breaking; see the stability policy).
5. **Propagate the version.** There are **seven** places it is written, not four —
   the plugin channel alone holds three of them:
   - `server.json` — top-level `version` **and** `packages[].version`
   - `manifest.json` (MCPB) — `version`
   - `plugins/instagram-mcp-ai/.claude-plugin/plugin.json` — `version` **and** the pinned
     `instagram-mcp-ai@<version>` in `mcpServers.instagram.args`
   - `.claude-plugin/marketplace.json` — `plugins[0].version`, the version shown
     in the install listing before anything is fetched
   - `src/index.ts` — `SERVER_VERSION`, the version the server reports to a client

   The drift test asserts the four *channels* agree and separately checks the two
   extra copies (the `npx` pin and the marketplace entry). `SERVER_VERSION` is
   checked by [`test/index.test.ts`](../test/index.test.ts) instead. Step 1 ran
   before the bump, so **run `npm run check` again after it**: the release workflow
   runs the same gate, but only once the tag is already public.

   Also update the pages that name the current version in prose: the status notes in
   [`README.md`](../README.md) and [plugin-install.md](plugin-install.md), the
   package table in the README, the three version labels in `docs/index.html`, and
   the `npx` examples.
6. **Update the changelog.** In [`CHANGELOG.md`](../CHANGELOG.md), move the
   `## [Unreleased]` entries into a new `## [x.y.z] - YYYY-MM-DD` section, reset
   `Unreleased` to empty, and fix up the link references (add the tag-compare link
   for the new version; point `Unreleased` at `…/compare/vx.y.z...HEAD`). Use the
   real release date — never a placeholder or a guessed one.

## Tag & publish

7. **Commit and tag. [human]** Commit the version bump + changelog, then create an
   annotated tag `vx.y.z` and push it. The tag drives the publish workflows, and a
   pushed tag is not safely retractable.
8. **npm publish with provenance. [human]** Publish via the release workflow:
   `npm publish` authenticated by the `NPM_TOKEN` repo secret, with provenance
   from `publishConfig.provenance` plus the job's OIDC `id-token` grant. The workflow re-runs
   the full gate (`npm run check`, including coverage thresholds and the audit) as
   its own step before the npm token is in scope, then publishes with
   `--ignore-scripts`. A manual `workflow_dispatch` re-run must be started from the
   `vx.y.z` tag, not a branch. Requires npm publish rights; an npm publish is
   effectively irreversible.
9. **Publish to the MCP registry. [human]** Publish `server.json` for
   `io.github.IvanBBaev/instagram-mcp-ai` **after** the npm publish succeeds — the
   registry validates against the published npm tarball. Public and immediate.
10. **Build and attach the MCPB bundle. [human]** Run `scripts/build-mcpb.sh . ./out`
    (never a bare `mcpb pack` from the repo root — it archives `src/`, `test/`, dev
    `node_modules` and local AI-harness files), attach the resulting
    `out/instagram-mcp-ai-<version>.mcpb` to the GitHub Release for the tag with
    `gh release upload`, and verify the bundle's `manifest.json` version matches the tag.
    - **MCPB token acquisition. [blocked — live]** The one-click install story for
      non-CLI users (keychain-backed `user_config`, getting a token into hand)
      depends on live OAuth and a published app; validate it on a clean machine
      before promoting the bundle.
11. **List the Claude Code plugin. [human]** The plugin is served from the git
    repo rather than the npm tarball (`.claude-plugin/` and `plugins/` are outside the `files`
    allowlist, asserted by `test/release/packaging.test.ts`). Both blockers are
    now closed:
    - **The repo IS a marketplace.** `.claude-plugin/marketplace.json` exists and
      lists this repo's single plugin with `"source": "./plugins/instagram-mcp-ai"`
      (resolved against the marketplace root, the repo root; the plugin root holds
      only `.claude-plugin/plugin.json` and `.claude-plugin/icon.png` and no
      `package.json`, so Claude Code runs no `npm ci` in the user's plugin cache), so
      `/plugin marketplace add IvanBBaev/instagram-mcp` resolves. Both manifests
      validate against the published JSON schemas. An earlier version of this step
      said tagging alone made the plugin installable; it did not, and the missing
      marketplace file was why.
    - **The `npx` pin needs step 8 to have landed.**
      `plugins/instagram-mcp-ai/.claude-plugin/plugin.json` launches `npx -y instagram-mcp-ai@<version>`,
      so the matching npm version must exist first. For `0.8.0` it does, and
      Claude Code has installed and started it from this repo; what remains is the
      directory listing.

    - **Anthropic's directory.** Submitted by the owner from the developer portal
      at `claude.ai/directory/manage` (paid claude.ai plan). Before submitting, run
      `claude plugin validate --strict ./plugins/instagram-mcp-ai`; it must report no
      directory warnings. The listing icon is `.claude-plugin/icon.png` (1024x1024
      PNG, the portal accepts 512 to 2048 px). The portal reads it only on the first
      save or submission, so it must be on the default branch before then.

    See [plugin-install.md](plugin-install.md) for the operator-facing page,
    including how the token reaches the server.

## Post-publish verification

12. **Install-test all four channels [blocked — live/human]:**
    - `npx instagram-mcp-ai` from a clean machine
    - the registry entry resolves in an MCP client
    - the `.mcpb` installs into Claude Desktop and connects
    - `/plugin install` picks up `plugins/instagram-mcp-ai/.claude-plugin/plugin.json` and the server
      starts under Claude Code
    Confirm every published version matches the tag.
13. **Announce / close out. [human]** Verify the changelog link references resolve
    and the GitHub Release notes match `CHANGELOG.md`.

## Current status

- **Runnable now:** steps 1, 2, 4–6 (offline) and the four-channel drift test.
- **Blocked on live credentials:** step 3, MCPB token acquisition, and the
  end-to-end install tests (step 12).
- **Requires a human:** steps 7–11 and the publish half of step 12 — deliberate,
  irreversible outward actions, never automated unattended.
- **Most urgent:** the MCP-registry submission (see the reality check above).
  The MCPB bundle is attached to the `v0.8.0` release, and the plugin was
  submitted to Anthropic's directory on 2026-11-19 (review pending). The npm name is claimed (`0.7.0`) and `0.8.0` is published, so the `npx` pin the plugin
  manifest carries now resolves against a real package; nothing but the manual
  submissions is in the way.
