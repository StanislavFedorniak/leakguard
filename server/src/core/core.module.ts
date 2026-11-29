import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { DatabaseModule } from '../database/database.module.js';
import { QueueModule } from '../queue/queue.module.js';

/**
 * Infrastructure shared by the API and the worker: configuration, database and queues.
 * Each process passes its own environment schema.
 */
@Module({})
export class CoreModule {
  static register(
    validate: (config: Record<string, unknown>) => EnvironmentVariables,
  ): DynamicModule {
    return {
      module: CoreModule,
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          cache: true,
          // Local development keeps a single .env in the repository root.
          // In production the variables come from the environment, and missing files are ignored.
          envFilePath: ['.env', '../.env'],
          validate,
        }),
        DatabaseModule,
        QueueModule,
      ],
      exports: [DatabaseModule, QueueModule],
    };
  }
}
