/**
 * Deterministic README section generators, shared by the docs-sync test and the
 * `gen:readme` script. Pure functions only: inputs in, Markdown string out — no
 * filesystem access and no imports of README/.env.example content. Keeping this
 * module side-effect-free lets the drift test and the generator script reuse the
 * exact same rendering, so the bytes they compare are guaranteed identical.
 */
import type { ToolSpec } from '../../src/mcp/define.js';

/**
 * Escape a value for safe, correctly-rendered use inside a Markdown table cell:
 * collapse newlines, HTML-escape `&<>` (so tokens like `<handle>` are not eaten
 * as tags), and backslash-escape the cell separator `|` and the backslash itself
 * (an unescaped one in front of a `|` would undo the separator's escape). Order
 * matters — `&` first so the entities introduced afterwards are not
 * double-escaped.
 */
function escapeCell(value: string): string {
  return value
    .replace(/\r?\n/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\|]/g, '\\$&')
    .trim();
}

/**
 * First sentence of a description: everything up to and including the first
 * sentence-final `.`, `!`, or `?` (one followed by whitespace or end-of-string).
 * Periods inside tokens like `business_discovery.username` are not sentence ends
 * because they are followed by a letter, so they never split the summary.
 */
function firstSentence(text: string): string {
  const trimmed = text.trim();
  const match = /[.!?](\s|$)/.exec(trimmed);
  return match === null ? trimmed : trimmed.slice(0, match.index + 1);
}

/** `Read` when the tool declares `readOnlyHint`, otherwise `Write` (every
 * mutating publishing/comments tool lacks the hint, so it renders `Write`). */
function accessOf(tool: ToolSpec): 'Read' | 'Write' {
  return tool.annotations.readOnlyHint === true ? 'Read' : 'Write';
}

/** Auth-path capability: the joined `paths`, or `both` when unrestricted. */
function authPathsOf(tool: ToolSpec): string {
  return tool.paths === undefined || tool.paths.length === 0 ? 'both' : tool.paths.join(', ');
}

/**
 * Render the tool catalog as a Markdown table. Rows are ordered by package in
 * the order packages first appear in `tools` (the registry order when passed
 * `allTools`), then by tool name — a stable ordering that depends only on the
 * input array.
 */
export function renderToolTable(tools: readonly ToolSpec[]): string {
  const packageOrder: string[] = [];
  for (const tool of tools) {
    if (!packageOrder.includes(tool.package)) packageOrder.push(tool.package);
  }
  // `indexOf` rather than a Map lookup: `packageOrder` is built from these very
  // tools, so every package is present, and `indexOf` says so in the type. A
  // `Map.get(...) ?? 0` would carry a fallback that can never run.
  const sorted = [...tools].sort((a, b) => {
    const rankA = packageOrder.indexOf(a.package);
    const rankB = packageOrder.indexOf(b.package);
    if (rankA !== rankB) return rankA - rankB;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });

  const header = '| Tool | Package | Auth paths | Access | Summary |';
  const divider = '| --- | --- | --- | --- | --- |';
  const rows = sorted.map((tool) => {
    const name = `\`${tool.name}\``;
    const summary = escapeCell(firstSentence(tool.description));
    return `| ${name} | ${tool.package} | ${authPathsOf(tool)} | ${accessOf(tool)} | ${summary} |`;
  });

  return [header, divider, ...rows].join('\n');
}

/**
 * Render the `.env.example` variable catalog as a Markdown table (Variable,
 * Default, Description), in file order. Only `KEY=value  # description` lines
 * become rows; blank lines, group-header comments (`# --- ... ---`), and other
 * pure-comment lines (including the commented `# IG_PROFILE_<NAME>_*` example)
 * are ignored. The `.env.example` text is passed in — this module never reads it.
 */
export function renderEnvCatalog(envExampleText: string): string {
  const header = '| Variable | Default | Description |';
  const divider = '| --- | --- | --- |';
  const rows: string[] = [];

  for (const rawLine of envExampleText.split('\n')) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(rawLine.trim());
    if (match === null) continue;
    /* c8 ignore start -- both groups are unconditional in the pattern, so a
       non-null match always carries them; the `?? ''` fallbacks exist only
       because `noUncheckedIndexedAccess` types indexed access into the match
       array as possibly-undefined. */
    const key = match[1] ?? '';
    const rest = match[2] ?? '';
    /* c8 ignore stop */
    const hashIndex = rest.indexOf('#');
    const value = (hashIndex === -1 ? rest : rest.slice(0, hashIndex)).trim();
    const description = hashIndex === -1 ? '' : rest.slice(hashIndex + 1).trim();
    const defaultCell = value === '' ? '' : `\`${value}\``;
    rows.push(`| \`${key}\` | ${defaultCell} | ${escapeCell(description)} |`);
  }

  return [header, divider, ...rows].join('\n');
}

/** One entry of the MCPB manifest's `tools` array (`{ name, description }`). */
export interface ManifestToolEntry {
  name: string;
  description: string;
}

/**
 * Render the MCPB manifest's `tools` array: one `{ name, description }` entry
 * per tool, in input order (the registry order when passed `allTools`), with
 * the description cut to its first sentence — the same summary the README
 * catalog shows, minus the Markdown-cell escaping (this lands in JSON, which
 * needs none). Claude Desktop shows this list in the extension's detail pane.
 */
export function renderManifestTools(tools: readonly ToolSpec[]): ManifestToolEntry[] {
  return tools.map((tool) => ({ name: tool.name, description: firstSentence(tool.description) }));
}
