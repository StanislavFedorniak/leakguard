import { Module } from '@nestjs/common';
import { RulesetService } from './ruleset.service.js';

/** Shared by the API and the worker. */
@Module({ providers: [RulesetService], exports: [RulesetService] })
export class RulesetModule {}
