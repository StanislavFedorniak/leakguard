import { describe, expect, it } from 'vitest';
import { SnakeNamingStrategy, toSnakeCase } from './snake-naming.strategy.js';

describe('toSnakeCase', () => {
  it.each([
    ['login', 'login'],
    ['accountLogin', 'account_login'],
    ['WebhookDelivery', 'webhook_delivery'],
    ['HTTPUrl', 'http_url'],
    ['sha256Hash', 'sha256_hash'],
    ['already_snake', 'already_snake'],
  ])('converts %s to %s', (input, expected) => {
    expect(toSnakeCase(input)).toBe(expected);
  });
});

describe('SnakeNamingStrategy', () => {
  const strategy = new SnakeNamingStrategy();

  it('keeps an explicit table name', () => {
    expect(strategy.tableName('User', 'app_user')).toBe('app_user');
    expect(strategy.tableName('IgnorePath', undefined)).toBe('ignore_path');
  });

  it('names columns and join columns', () => {
    expect(strategy.columnName('githubId', '', [])).toBe('github_id');
    expect(strategy.joinColumnName('requestedBy', 'id')).toBe('requested_by_id');
  });

  it('builds readable constraint names', () => {
    expect(strategy.primaryKeyName('scan')).toBe('pk_scan');
    expect(strategy.foreignKeyName('scan', ['repository_id'])).toBe('fk_scan_repository_id');
    expect(strategy.indexName('scan', ['a', 'b'])).toBe('idx_scan_a_b');
    expect(strategy.uniqueConstraintName('scan', ['a'])).toBe('uq_scan_a');
  });

  it('fails instead of letting PostgreSQL truncate a long name', () => {
    expect(() => strategy.indexName('table', ['x'.repeat(60)])).toThrow(/too long/);
  });
});
