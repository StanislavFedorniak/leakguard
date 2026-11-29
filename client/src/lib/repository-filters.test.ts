import { describe, expect, it } from 'vitest';
import { changeFilters, parseFilters, toSearchParams } from './repository-filters';

describe('parseFilters', () => {
  it('reads all filters', () => {
    expect(parseFilters(new URLSearchParams('page=3&installation=i1&search=demo'))).toEqual({
      page: 3,
      installationId: 'i1',
      search: 'demo',
    });
  });

  it.each(['', 'page=0', 'page=-1', 'page=1.5', 'page=abc', 'page=1e30'])(
    'falls back to the first page for "%s"',
    (query) => {
      expect(parseFilters(new URLSearchParams(query)).page).toBe(1);
    },
  );

  it('limits the search to what the API accepts', () => {
    const { search } = parseFilters(new URLSearchParams({ search: ` ${'x'.repeat(200)}` }));

    expect(search).toBe('x'.repeat(100));
  });
});

describe('toSearchParams', () => {
  it('is the inverse of parseFilters', () => {
    const filters = { page: 2, installationId: 'i1', search: 'a & b' };

    expect(parseFilters(toSearchParams(filters))).toEqual(filters);
  });

  it('leaves defaults out', () => {
    expect(toSearchParams({ page: 1, installationId: '', search: '' }).toString()).toBe('');
  });
});

describe('changeFilters', () => {
  const current = { page: 4, installationId: 'i1', search: 'demo' };

  it('returns to the first page when a filter changes', () => {
    expect(changeFilters(current, { search: 'x' })).toEqual({ ...current, page: 1, search: 'x' });
  });

  it('changes the page alone', () => {
    expect(changeFilters(current, { page: 5 })).toEqual({ ...current, page: 5 });
  });
});
