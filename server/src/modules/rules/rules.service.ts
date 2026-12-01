import { BUILTIN_RULES, CONFIG_RULE_IDS } from '@leakguard/detector';
import type { BuiltinRuleItem, RuleSettings } from '@leakguard/shared';
import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { InstallationAccessService } from '../installations/installation-access.service.js';
import { RepositoryAccessService } from '../repositories/repository-access.service.js';
import { CustomRule } from './custom-rule.entity.js';
import { toCustomRuleItem } from './custom-rules.service.js';
import { toIgnorePathItem } from './ignore-paths.service.js';
import { RescansService } from './rescans.service.js';
import { RuleOverride } from './rule-override.entity.js';
import { RulesetService } from './ruleset.service.js';

const BUILTIN: readonly Omit<BuiltinRuleItem, 'enabled'>[] = [
  ...BUILTIN_RULES.map(({ id, category }) => ({ id, category })),
  ...CONFIG_RULE_IDS.map((id) => ({ id, category: null })),
];

@Injectable()
export class RulesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly installations: InstallationAccessService,
    private readonly repositories: RepositoryAccessService,
    private readonly rulesets: RulesetService,
    private readonly rescans: RescansService,
  ) {}

  async settings(userId: string, installationId: string): Promise<RuleSettings> {
    const role = await this.installations.findRole(userId, installationId);
    if (!role) {
      throw new NotFoundException();
    }
    const { manager } = this.dataSource;
    const visible = await this.repositories.visibleIds(userId, installationId);
    const [overrides, customRules, ignorePaths, outdated] = await Promise.all([
      manager.findBy(RuleOverride, { installationId, enabled: false }),
      manager.find(CustomRule, { where: { installationId }, order: { name: 'ASC' } }),
      // A path of a hidden repository may tell what is in it.
      this.rulesets.ignorePaths(installationId, visible),
      this.rescans.countOutdated(userId, installationId),
    ]);
    const disabled = new Set(overrides.map(({ ruleId }) => ruleId));
    return {
      role,
      builtinRules: BUILTIN.map((rule) => ({ ...rule, enabled: !disabled.has(rule.id) })),
      customRules: customRules.map(toCustomRuleItem),
      ignorePaths: ignorePaths.map(toIgnorePathItem),
      outdated,
    };
  }

  /** The caller has checked that the user is an owner. Only deviations are stored. */
  async setBuiltin(installationId: string, ruleId: string, enabled: boolean): Promise<void> {
    if (!BUILTIN.some(({ id }) => id === ruleId)) {
      throw new NotFoundException();
    }
    const { manager } = this.dataSource;
    if (enabled) {
      await manager.delete(RuleOverride, { installationId, ruleId });
    } else {
      await manager.upsert(RuleOverride, { installationId, ruleId, enabled }, [
        'installationId',
        'ruleId',
      ]);
    }
  }
}
