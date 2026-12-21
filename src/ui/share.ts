// Sharing a flake as a link (S9.4). The link is the app's own address (the page's origin and
// the base it was built for) with the document after `#f=`, as `core/codec.ts` writes it, so it
// opens wherever the app is served. Web Share sends it where the platform has it; otherwise it
// goes to the clipboard.

import { encode } from '../core/codec.ts';
import type { FlakeDocument } from '../core/document.ts';
import { SHARE } from './constants.ts';

/** The full link for encoded document text. */
export function linkFromText(
  text: string,
  origin: string = window.location.origin,
  base: string = import.meta.env.BASE_URL,
): string {
  return new URL(`${base}${SHARE.hashKey}${text}`, origin).href;
}

/** The link for a document, or null when it is too large to share (past the share limits). */
export async function linkFor(doc: FlakeDocument): Promise<string | null> {
  const text = await encode(doc);
  return text === null ? null : linkFromText(text);
}

/**
 * What a tap on Share came to: sent through the share sheet, copied, cancelled by the person in
 * the share sheet, too large to share, or the clipboard refused.
 */
export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'too-long' | 'failed';

/**
 * Shares a link (null: too large). Web Share when the platform has it; if the share sheet fails
 * for any reason but the person closing it, the clipboard instead. Call it straight from the tap,
 * with the link already made, so the browser still counts it as the person's own action.
 */
export async function shareLink(link: string | null, title: string): Promise<ShareOutcome> {
  if (link === null) return 'too-long';
  if ('share' in navigator) {
    try {
      await navigator.share({ title, text: SHARE.text, url: link });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(link);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** The message a share outcome shows, or null for none (the share sheet was its own answer). */
export function shareMessage(outcome: ShareOutcome): string | null {
  switch (outcome) {
    case 'copied':
      return SHARE.copied;
    case 'too-long':
      return SHARE.tooLong;
    case 'failed':
      return SHARE.failed;
    default:
      return null;
  }
}
