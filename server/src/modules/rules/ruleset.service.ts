import { Injectable } from '@nestjs/common';
import { DataSource, In, IsNull } from 'typeorm';
import { CustomRule } from './custom-rule.entity.js';
import { IgnorePath } from './ignore-path.entity.js';
import { RuleOverride } from './rule-override.entity.js';
import type { Ruleset } from './rules-hash.js';

/** The rules of an installation. Ignore paths may differ between its repositories. */
export class InstallationRules {
  constructor(
    private readonly overrides: readonly RuleOverride[],
    private readonly customRules: readonly CustomRule[],
    private readonly ignorePaths: readonly IgnorePath[],
  ) {}

  forRepository(repositoryId: string): Ruleset {
    const applies = ({ repositoryId: scope }: IgnorePath) =>
      scope === null || scope === repositoryId;
    return {
      disabledRuleIds: this.overrides.map(({ ruleId }) => ruleId),
      customRules: this.customRules,
      ignorePatterns: this.ignorePaths.filter(applies).map(({ pattern }) => pattern),
    };
  }
}

@Injectable()
export class RulesetService {
  constructor(private readonly dataSource: DataSource) {}

  async load(installationId: string): Promise<InstallationRules> {
    const { manager } = this.dataSource;
    return new InstallationRules(
      await manager.findBy(RuleOverride, { installationId, enabled: false }),
      await manager.find(CustomRule, {
        where: { installationId, enabled: true },
        order: { id: 'ASC' },
      }),
      await this.ignorePaths(installationId),
    );
  }

  /**
   * In the order they apply: a later pattern may negate an earlier one, and the repository has the
   * last word. `repositoryIds` leaves out the paths of other repositories, and loads these.
   */
  ignorePaths(installationId: string, repositoryIds?: readonly string[]): Promise<IgnorePath[]> {
    return this.dataSource.manager.find(IgnorePath, {
      where: repositoryIds
        ? [
            { installationId, repositoryId: IsNull() },
            { installationId, repositoryId: In(repositoryIds) },
          ]
        : { installationId },
      relations: { repository: repositoryIds !== undefined },
      order: { repositoryId: { direction: 'ASC', nulls: 'FIRST' }, createdAt: 'ASC', id: 'ASC' },
    });
  }
}
