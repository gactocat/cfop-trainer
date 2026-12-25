// What a short share link holds, for its page on the server (/s/<id>): read
// from the database by its id with the public key (read_share_link, which
// never lists). A link found is kept in this server's memory for an hour at
// most, so a deleted one stops opening within the hour; one not found, or a
// database that does not answer, is asked for again each time. Not Next.js's
// data cache: past its time that answers once more with what it had.

import { decodePracticeLink } from '@/lib/practice-link';
import { isShareLinkId } from '@/lib/share-link/share-link';
import { decodeSolveLink } from '@/lib/solve/solve-link';
import type { ShareLinkOptions } from './share-link-handler';

/** `missing`: no such link (never made, or deleted). `unavailable`: the database did not answer. */
export type OpenedLink = { state: 'found'; data: string } | { state: 'missing' } | { state: 'unavailable' };

const KEPT_MS = 60 * 60_000;
const KEPT_MAX = 500;
const TIMEOUT_MS = 8000;

export function createShareLinkReader(options: ShareLinkOptions) {
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? (() => new Date());
  const supabase = options.supabaseUrl?.replace(/\/+$/, '');
  const kept = new Map<string, { data: string; until: number }>();
  return async function read(id: string): Promise<OpenedLink> {
    if (!isShareLinkId(id)) return { state: 'missing' };
    const at = now().getTime();
    const known = kept.get(id);
    if (known && known.until > at) return { state: 'found', data: known.data };
    kept.delete(id);
    if (!supabase || !options.supabaseKey) return { state: 'unavailable' };
    let data: unknown;
    try {
      const response = await fetcher(`${supabase}/rest/v1/rpc/read_share_link`, {
        method: 'POST',
        headers: { apikey: options.supabaseKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_id: id }),
        cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        console.error(`Share link: the database answered HTTP ${response.status}`);
        return { state: 'unavailable' };
      }
      data = await response.json();
    } catch (error) {
      console.error(`Share link: ${error instanceof Error ? error.name : 'request failed'}`);
      return { state: 'unavailable' };
    }
    // Kept past the website by a caller of its own, a link may hold anything: only what reads as a solve is shown.
    if (typeof data !== 'string' || (!decodeSolveLink(data) && !decodePracticeLink(data))) return { state: 'missing' };
    if (kept.size >= KEPT_MAX) kept.delete(kept.keys().next().value!);
    kept.set(id, { data, until: at + KEPT_MS });
    return { state: 'found', data };
  };
}
