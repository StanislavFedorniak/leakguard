import {
  compileCustomRule,
  createDetector,
  type Detector,
  IgnoreMatcher,
  type RuleDefinition,
} from '@leakguard/detector';
import { Injectable, Logger } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import { CustomRule } from '../rules/custom-rule.entity.js';
import { IgnorePath } from '../rules/ignore-path.entity.js';
import { RuleOverride } from '../rules/rule-override.entity.js';

export interface ScanRules {
  readonly detector: Detector;
  /** Ignore paths of the user, for the checks of configuration files. */
  readonly ignore: IgnoreMatcher;
  readonly disabledRuleIds: ReadonlySet<string>;
}

/** Builds a detector with the settings of an installation. */
@Injectable()
export class DetectorFactory {
  private readonly logger = new Logger(DetectorFactory.name);

  constructor(private readonly dataSource: DataSource) {}

  async create(installationId: string, repositoryId: string): Promise<ScanRules> {
    const { manager } = this.dataSource;
    const overrides = await manager.findBy(RuleOverride, { installationId, enabled: false });
    const customRules = await manager.findBy(CustomRule, { installationId, enabled: true });
    const ignorePaths = await manager.find(IgnorePath, {
      where: [
        { installationId, repositoryId: IsNull() },
        { installationId, repositoryId },
      ],
      // A later pattern may negate an earlier one, and the repository has the last word.
      order: { repositoryId: { direction: 'ASC', nulls: 'FIRST' }, createdAt: 'ASC', id: 'ASC' },
    });

    const disabledRuleIds = new Set(overrides.map(({ ruleId }) => ruleId));
    const ignorePatterns = ignorePaths.map(({ pattern }) => pattern);
    return {
      detector: createDetector({
        disabledRuleIds: [...disabledRuleIds],
        ignorePatterns,
        customRules: customRules.flatMap((rule) => this.compile(rule)),
      }),
      ignore: IgnoreMatcher.fromPatterns(ignorePatterns),
      disabledRuleIds,
    };
  }

  /** Rules are validated when saved; one that no longer passes must not stop the scan. */
  private compile(rule: CustomRule): RuleDefinition[] {
    const result = compileCustomRule(rule);
    if (!result.ok) {
      this.logger.warn(`Custom rule ${rule.id} skipped: ${result.error}`);
      return [];
    }
    return [result.rule];
  }
}
