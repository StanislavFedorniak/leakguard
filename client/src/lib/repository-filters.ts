import { REPOSITORY_SEARCH_MAX_LENGTH } from '@leakguard/shared';

export type RepositoryFilters = {
  page: number;
  installationId: string;
  search: string;
};

/** Reads the filters from the URL. Anyone can edit it, so invalid values fall back to defaults. */
export function parseFilters(params: URLSearchParams): RepositoryFilters {
  const page = Number(params.get('page') ?? 1);
  return {
    page: Number.isInteger(page) && page >= 1 && page <= 1_000_000 ? page : 1,
    installationId: params.get('installation') ?? '',
    search: (params.get('search') ?? '').trim().slice(0, REPOSITORY_SEARCH_MAX_LENGTH),
  };
}

/** Defaults are left out, so that the same view always has the same URL. */
export function toSearchParams({ page, installationId, search }: RepositoryFilters) {
  const params = new URLSearchParams();
  if (installationId) {
    params.set('installation', installationId);
  }
  if (search) {
    params.set('search', search);
  }
  if (page > 1) {
    params.set('page', String(page));
  }
  return params;
}

/** A change of any filter returns to the first page: the old page number has no meaning there. */
export function changeFilters(
  current: RepositoryFilters,
  change: Partial<RepositoryFilters>,
): RepositoryFilters {
  return { ...current, page: 1, ...change };
}
