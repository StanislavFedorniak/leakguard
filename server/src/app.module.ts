import { Module } from '@nestjs/common';
import { validateApiEnv } from './config/env.validation.js';
import { CoreModule } from './core/core.module.js';
import { LoggingModule } from './logging/logging.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { FindingsModule } from './modules/findings/findings.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { InstallationsModule } from './modules/installations/installations.module.js';
import { RepositoriesModule } from './modules/repositories/repositories.module.js';
import { RulesModule } from './modules/rules/rules.module.js';
import { ScansModule } from './modules/scans/scans.module.js';
import { WebhooksModule } from './modules/webhooks/webhooks.module.js';

/** Root module of the HTTP API process. */
@Module({
  imports: [
    LoggingModule,
    CoreModule.register(validateApiEnv),
    AuthModule,
    HealthModule,
    InstallationsModule,
    RepositoriesModule,
    ScansModule,
    FindingsModule,
    RulesModule,
    WebhooksModule,
  ],
})
export class AppModule {}
