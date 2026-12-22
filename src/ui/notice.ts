// The little messages near the paper, as whoever has one to say hands it over; `Notices.tsx` shows
// them. Each is a new object, so the same message said again starts its time afresh.

import type { History } from '../core/history.ts';

export type Notice =
  /** A stroke or a stamp cut nothing. */
  | { kind: 'hint'; text: string }
  /** Surprise has nothing more to cut on this sheet. */
  | { kind: 'ready'; history: History }
  /** The cut left a choice of piece. */
  | { kind: 'keep'; history: History };
