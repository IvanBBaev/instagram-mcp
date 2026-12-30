/**
 * Warnings about text and URLs a write preview cannot show as they are sent
 * (Layer 3, CC-PUB-78). The preview flattens invisible characters, the redactor
 * masks credentials on the way out, and a media URL is reduced to its host; the
 * request to Instagram carries the original in all three cases. Each warning
 * says so without repeating the hidden value.
 *
 * Import boundary: `core/redact`, `core/untrusted` and the `ToolContext` type.
 */
import type { ToolContext } from '../mcp/define.js';
import { processSecrets } from '../core/redact.js';
import { hiddenCharacters } from '../core/untrusted.js';

/** Most distinct code points one warning names. */
const MAX_NAMED_CODE_POINTS = 5;

/**
 * What the preview of each public text leaves out, keyed by the argument the
 * text came from. An absent text says nothing.
 */
export function textWarnings(
  ctx: Pick<ToolContext, 'secrets'>,
  texts: Readonly<Record<string, string | undefined>>,
): string[] {
  const redact = (ctx.secrets ?? processSecrets).redactor();
  const warnings: string[] = [];
  for (const [field, text] of Object.entries(texts)) {
    if (text === undefined) continue;
    const { count, codePoints } = hiddenCharacters(text);
    if (count > 0) {
      const named = codePoints.slice(0, MAX_NAMED_CODE_POINTS).join(', ');
      const more = codePoints.length > MAX_NAMED_CODE_POINTS ? ', …' : '';
      warnings.push(
        `${field} contains ${count} invisible or text-direction character(s) (${named}${more}) ` +
          'that the preview does not show; they are sent to Instagram as written.',
      );
    }
    if (redact(text) !== text) {
      warnings.push(
        `${field} contains what looks like an access token or another secret. It is masked here, ` +
          'but it is sent to Instagram as written: remove it unless it is meant to be public.',
      );
    }
  }
  return warnings;
}

/**
 * A user name or password inside a media URL, keyed by the argument. The preview
 * shows the host only, so nothing else would tell the approver that the URL hands
 * a login to Instagram. Every URL has already passed `assertHttpsUrl`, so the
 * parse cannot throw here.
 */
export function urlWarnings(urls: Readonly<Record<string, string | undefined>>): string[] {
  const warnings: string[] = [];
  for (const [field, url] of Object.entries(urls)) {
    if (url === undefined) continue;
    const { username, password } = new URL(url);
    if (username !== '' || password !== '') {
      warnings.push(
        `${field} contains a user name or password, which the preview does not show; ` +
          'the URL is sent to Instagram as written.',
      );
    }
  }
  return warnings;
}

/** `{ 'name[0]': first, 'name[1]': second, … }`: a list argument, keyed for the functions above. */
export function indexed(name: string, values: readonly string[] = []): Record<string, string> {
  return Object.fromEntries(values.map((value, i) => [`${name}[${i}]`, value]));
}
