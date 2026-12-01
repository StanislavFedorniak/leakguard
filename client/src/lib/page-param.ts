/** The server accepts no larger one. */
const MAX_PAGE = 1_000_000;

/** Reads the page from the URL. Anyone can edit it, so an invalid value is the first page. */
export function parsePage(params: URLSearchParams, name = 'page'): number {
  const page = Number(params.get(name) ?? 1);
  return Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1;
}

/** Changes one page and keeps the rest of the URL. The first page is left out. */
export function withPage(params: URLSearchParams, name: string, page: number): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete(name);
  if (page > 1) {
    next.set(name, String(page));
  }
  return next;
}
