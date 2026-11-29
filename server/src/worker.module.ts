import { Module } from '@nestjs/common';
import { validateEnv } from './config/env.validation.js';
import { CoreModule } from './core/core.module.js';

/** Root module of the background worker process. Queue processors are registered here. */
@Module({
  imports: [CoreModule.register(validateEnv)],
})
export class WorkerModule {}
