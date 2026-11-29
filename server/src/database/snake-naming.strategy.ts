import { DefaultNamingStrategy, type NamingStrategyInterface, type Table } from 'typeorm';

/** `accountLogin` → `account_login`, `HTTPUrl` → `http_url`. */
export function toSnakeCase(name: string): string {
  return name
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/([a-z\d])([A-Z])/g, '$1_$2')
    .toLowerCase();
}

/** PostgreSQL silently truncates longer identifiers, which would make names ambiguous. */
const MAX_IDENTIFIER_LENGTH = 63;

/**
 * snake_case tables and columns, and readable constraint names (`fk_scan_repository_id`
 * instead of a hash), so that a constraint violation is clear from the error alone.
 */
export class SnakeNamingStrategy extends DefaultNamingStrategy implements NamingStrategyInterface {
  override tableName(targetName: string, userSpecifiedName: string | undefined): string {
    return userSpecifiedName ?? toSnakeCase(targetName);
  }

  override columnName(
    propertyName: string,
    customName: string | undefined,
    embeddedPrefixes: string[],
  ): string {
    // TypeORM passes an empty string when the column has no custom name.
    return toSnakeCase([...embeddedPrefixes, customName || propertyName].join('_'));
  }

  override relationName(propertyName: string): string {
    return toSnakeCase(propertyName);
  }

  override joinColumnName(relationName: string, referencedColumnName: string): string {
    return toSnakeCase(`${relationName}_${referencedColumnName}`);
  }

  override primaryKeyName(tableOrName: Table | string): string {
    return this.constraintName('pk', tableOrName, []);
  }

  override uniqueConstraintName(tableOrName: Table | string, columnNames: string[]): string {
    return this.constraintName('uq', tableOrName, columnNames);
  }

  override relationConstraintName(tableOrName: Table | string, columnNames: string[]): string {
    return this.constraintName('uq', tableOrName, columnNames);
  }

  override foreignKeyName(tableOrName: Table | string, columnNames: string[]): string {
    return this.constraintName('fk', tableOrName, columnNames);
  }

  override indexName(tableOrName: Table | string, columnNames: string[]): string {
    return this.constraintName('idx', tableOrName, columnNames);
  }

  private constraintName(
    prefix: string,
    tableOrName: Table | string,
    columnNames: readonly string[],
  ): string {
    const name = [prefix, this.getTableName(tableOrName), ...columnNames].join('_');
    if (name.length > MAX_IDENTIFIER_LENGTH) {
      throw new Error(`Identifier "${name}" is too long, name the constraint explicitly`);
    }
    return name;
  }
}
