/** The server accepts no larger one. */
const MAX_PAGE = 1_000_000;

/** Reads the page from the URL. Anyone can edit it, so an invalid value is the first page. */
export function parsePage(params: URLSearchParams): number {
  const page = Number(params.get('page') ?? 1);
  return Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1;
}
