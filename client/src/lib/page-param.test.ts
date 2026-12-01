import { describe, expect, it } from 'vitest';
import { parsePage, withPage } from './page-param';

describe('parsePage', () => {
  it('reads the named parameter', () => {
    expect(parsePage(new URLSearchParams('page=2&places=3'), 'places')).toBe(3);
  });
});

describe('withPage', () => {
  it('changes one page and keeps the rest', () => {
    const params = new URLSearchParams('places=2&history=3');

    expect(withPage(params, 'places', 4).toString()).toBe('history=3&places=4');
    expect(withPage(params, 'places', 1).toString()).toBe('history=3');
    expect(params.toString()).toBe('places=2&history=3');
  });
});
