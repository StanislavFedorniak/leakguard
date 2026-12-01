import {
  compileCustomRule,
  createDetector,
  type CustomRuleInput,
  type Detector,
  IgnoreMatcher,
  type RuleDefinition,
} from '@leakguard/detector';
import { Injectable, Logger } from '@nestjs/common';
import { rulesHash } from '../rules/rules-hash.js';
import { RulesetService } from '../rules/ruleset.service.js';

export interface ScanRules {
  readonly detector: Detector;
  /** Ignore paths of the user, for the checks of configuration files. */
  readonly ignore: IgnoreMatcher;
  readonly disabledRuleIds: ReadonlySet<string>;
  readonly customRuleIds: ReadonlySet<string>;
  readonly hash: string;
}

/** Builds a detector with the settings of an installation. */
@Injectable()
export class DetectorFactory {
  private readonly logger = new Logger(DetectorFactory.name);

  constructor(private readonly rulesets: RulesetService) {}

  async create(installationId: string, repositoryId: string): Promise<ScanRules> {
    const ruleset = (await this.rulesets.load(installationId)).forRepository(repositoryId);
    const { disabledRuleIds, customRules, ignorePatterns } = ruleset;
    return {
      detector: createDetector({
        disabledRuleIds,
        ignorePatterns,
        customRules: customRules.flatMap((rule) => this.compile(rule)),
      }),
      ignore: IgnoreMatcher.fromPatterns(ignorePatterns),
      disabledRuleIds: new Set(disabledRuleIds),
      customRuleIds: new Set(customRules.map(({ id }) => id)),
      hash: rulesHash(ruleset),
    };
  }

  /** Rules are validated when saved; one that no longer passes must not stop the scan. */
  private compile(rule: CustomRuleInput): RuleDefinition[] {
    const result = compileCustomRule(rule);
    if (!result.ok) {
      this.logger.warn(`Custom rule ${rule.id} skipped: ${result.error}`);
      return [];
    }
    return [result.rule];
  }
}
