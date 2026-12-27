// How a search finds things. Pure, so it can be tested without a window.

/** True when a text has every word of a query, in any order and in letters of any size. */
export function has(text: string, query: string): boolean {
  const lower = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => lower.includes(word));
}
