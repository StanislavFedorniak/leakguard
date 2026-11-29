export const PAGE_SIZE = 100;

export interface GitHubPage<T> {
  readonly total: number;
  readonly items: readonly T[];
}

/**
 * Reads pages until GitHub has nothing more or `maxPages` is reached. The list may shift between
 * two requests, so items are unique by `key`, and `complete` says whether all were received.
 */
export async function fetchAllPages<T>(
  fetchPage: (page: number) => Promise<GitHubPage<T>>,
  key: (item: T) => string,
  maxPages: number,
): Promise<{ items: T[]; complete: boolean }> {
  const items = new Map<string, T>();
  let total = 0;
  for (let page = 1; page <= maxPages; page++) {
    // Sequential on purpose: GitHub asks clients not to send requests in parallel.
    const result = await fetchPage(page);
    total = result.total;
    for (const item of result.items) {
      items.set(key(item), item);
    }
    if (result.items.length < PAGE_SIZE) {
      break;
    }
  }
  return { items: [...items.values()], complete: items.size === total };
}
