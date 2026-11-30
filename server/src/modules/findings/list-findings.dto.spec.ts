import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { ListFindingsDto } from './list-findings.dto.js';

function parse(query: Record<string, unknown>) {
  const dto = plainToInstance(ListFindingsDto, query);
  const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
  return { dto, invalid: errors.map(({ property }) => property) };
}

describe('ListFindingsDto', () => {
  it('has defaults', () => {
    const { dto, invalid } = parse({});
    expect(invalid).toEqual([]);
    expect(dto).toMatchObject({ page: 1, limit: 20, sort: 'risk' });
  });

  it('accepts a parameter given once or repeatedly', () => {
    expect(parse({ status: 'open' }).dto.status).toEqual(['open']);
    expect(parse({ severity: ['high', 'critical'] }).dto.severity).toEqual(['high', 'critical']);
  });

  it('reads booleans', () => {
    expect(parse({ onBranch: 'false' }).dto.onBranch).toBe(false);
    expect(parse({ onBranch: 'true' }).dto.onBranch).toBe(true);
  });

  it.each([
    ['status', ''],
    ['status', ['open', 'unknown']],
    ['status', { a: 'open' }],
    ['severity', Array.from({ length: 5 }, () => 'high')],
    ['kind', ['secret']],
    ['onBranch', 'yes'],
    ['sort', 'score'],
    ['repositoryId', '1'],
    ['limit', '101'],
    ['fingerprint', 'x'],
  ])('refuses %s = %j', (property, value) => {
    expect(parse({ [property]: value }).invalid).toEqual([property]);
  });
});
