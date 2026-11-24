import type { Message } from './types.ts';

/** Drain missed messages without using optimistic/send-response sequence IDs. */
export async function syncMessages(
  fetchPage: (cursor: { after?: number }, signal: AbortSignal) => Promise<Message[]>,
  cursor: number | null,
  signal: AbortSignal,
  apply: (messages: Message[], through: number | null) => void,
): Promise<{ through: number | null; hasOlder?: boolean }> {
  let through = cursor;
  let page: Message[];
  do {
    page = await fetchPage(through === null ? {} : { after: through }, signal);
    if (signal.aborted) return { through };
    if (page.length) through = Math.max(...page.map(row => row.seq));
    apply(page, through);
    if (cursor === null) return { through, hasOlder: page.length === 50 };
  } while (page.length === 50);
  return { through };
}
