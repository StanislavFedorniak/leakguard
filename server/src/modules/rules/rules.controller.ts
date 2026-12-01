import type { CustomRuleItem, IgnorePathItem, RescanResult, RuleSettings } from '@leakguard/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import type { Session } from '../auth/auth.service.js';
import { CurrentSession } from '../auth/session.guard.js';
import { InstallationOwnerGuard } from '../installations/installation-owner.guard.js';
import { AddIgnorePathDto } from './add-ignore-path.dto.js';
import { CustomRulesService } from './custom-rules.service.js';
import { IgnorePathsService } from './ignore-paths.service.js';
import { RescansService } from './rescans.service.js';
import { RulesService } from './rules.service.js';
import { SaveCustomRuleDto } from './save-custom-rule.dto.js';
import { SetBuiltinRuleDto } from './set-builtin-rule.dto.js';

@Controller('installations/:installationId')
export class RulesController {
  constructor(
    private readonly rules: RulesService,
    private readonly customRules: CustomRulesService,
    private readonly ignorePaths: IgnorePathsService,
    private readonly rescans: RescansService,
  ) {}

  @Get('rules')
  settings(
    @CurrentSession() session: Session,
    @Param('installationId', ParseUUIDPipe) installationId: string,
  ): Promise<RuleSettings> {
    return this.rules.settings(session.userId, installationId);
  }

  @UseGuards(InstallationOwnerGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Put('rules/builtin/:ruleId')
  setBuiltin(
    @Param('installationId', ParseUUIDPipe) installationId: string,
    @Param('ruleId') ruleId: string,
    @Body() { enabled }: SetBuiltinRuleDto,
  ): Promise<void> {
    return this.rules.setBuiltin(installationId, ruleId, enabled);
  }

  @UseGuards(InstallationOwnerGuard)
  @Post('custom-rules')
  createCustom(
    @Param('installationId', ParseUUIDPipe) installationId: string,
    @Body() body: SaveCustomRuleDto,
  ): Promise<CustomRuleItem> {
    return this.customRules.create(installationId, body);
  }

  @UseGuards(InstallationOwnerGuard)
  @Put('custom-rules/:id')
  updateCustom(
    @Param('installationId', ParseUUIDPipe) installationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveCustomRuleDto,
  ): Promise<CustomRuleItem> {
    return this.customRules.update(installationId, id, body);
  }

  @UseGuards(InstallationOwnerGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('custom-rules/:id')
  removeCustom(
    @Param('installationId', ParseUUIDPipe) installationId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.customRules.remove(installationId, id);
  }

  @UseGuards(InstallationOwnerGuard)
  @Post('ignore-paths')
  addIgnorePath(
    @CurrentSession() session: Session,
    @Param('installationId', ParseUUIDPipe) installationId: string,
    @Body() body: AddIgnorePathDto,
  ): Promise<IgnorePathItem> {
    return this.ignorePaths.add(session.userId, installationId, body);
  }

  @UseGuards(InstallationOwnerGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('ignore-paths/:id')
  removeIgnorePath(
    @CurrentSession() session: Session,
    @Param('installationId', ParseUUIDPipe) installationId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.ignorePaths.remove(session.userId, installationId, id);
  }

  /** Scans again what was scanned with other rules. */
  @UseGuards(InstallationOwnerGuard)
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('rescans')
  async rescan(
    @CurrentSession() session: Session,
    @Param('installationId', ParseUUIDPipe) installationId: string,
  ): Promise<RescanResult> {
    return { scheduled: await this.rescans.start(session.userId, installationId) };
  }
}
