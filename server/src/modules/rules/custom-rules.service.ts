import { compileCustomRule } from '@leakguard/detector';
import { type CustomRuleItem, MAX_CUSTOM_RULES, type SaveCustomRule } from '@leakguard/shared';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { isUniqueViolation } from '../../database/unique-violation.js';
import { SecretTextPolicy } from '../secret-text/secret-text-policy.js';
import { CustomRule } from './custom-rule.entity.js';
import { lockRules } from './lock-rules.js';
import type { SaveCustomRuleDto } from './save-custom-rule.dto.js';

function fieldsOf(rule: SaveCustomRule): SaveCustomRule {
  return {
    name: rule.name,
    pattern: rule.pattern,
    caseInsensitive: rule.caseInsensitive,
    confidence: rule.confidence,
    keywords: rule.keywords,
    credentialClass: rule.credentialClass,
    enabled: rule.enabled,
  };
}

export function toCustomRuleItem(rule: CustomRule): CustomRuleItem {
  return { id: rule.id, ...fieldsOf(rule) };
}

/** The caller has checked that the user is an owner. */
@Injectable()
export class CustomRulesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly texts: SecretTextPolicy,
  ) {}

  async create(installationId: string, dto: SaveCustomRuleDto): Promise<CustomRuleItem> {
    this.validate(dto);
    return this.refusingDuplicates(() =>
      this.dataSource.transaction(async (manager) => {
        await lockRules(manager, installationId);
        if ((await manager.countBy(CustomRule, { installationId })) >= MAX_CUSTOM_RULES) {
          throw new ConflictException(`At most ${MAX_CUSTOM_RULES} custom rules`);
        }
        const rule = manager.create(CustomRule, { ...fieldsOf(dto), installationId });
        return toCustomRuleItem(await manager.save(rule));
      }),
    );
  }

  async update(
    installationId: string,
    id: string,
    dto: SaveCustomRuleDto,
  ): Promise<CustomRuleItem> {
    this.validate(dto);
    const { manager } = this.dataSource;
    return this.refusingDuplicates(async () => {
      const { affected } = await manager.update(CustomRule, { id, installationId }, fieldsOf(dto));
      if (!affected) {
        throw new NotFoundException();
      }
      return { id, ...fieldsOf(dto) };
    });
  }

  async remove(installationId: string, id: string): Promise<void> {
    const { affected } = await this.dataSource.manager.delete(CustomRule, { id, installationId });
    if (!affected) {
      throw new NotFoundException();
    }
  }

  /** Never quotes what the user has sent. */
  private validate(dto: SaveCustomRuleDto): void {
    const { name, pattern, keywords } = dto;
    const hasSecret =
      [name, ...keywords].some((text) => this.texts.containsSecret(text)) ||
      this.texts.patternContainsSecret(pattern);
    if (hasSecret) {
      throw new UnprocessableEntityException('The rule contains a secret');
    }
    const result = compileCustomRule({ id: 'new', ...fieldsOf(dto) });
    if (!result.ok) {
      throw new UnprocessableEntityException(`Invalid pattern: ${result.error}`);
    }
  }

  private async refusingDuplicates<T>(save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (error) {
      throw isUniqueViolation(error) ? new ConflictException('The name is taken') : error;
    }
  }
}
