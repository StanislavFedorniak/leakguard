import type { MigrationInterface } from 'typeorm';
import { InitialSchema1795955051225 } from './1795955051225-initial-schema.js';
import { RepositoryAccess1795960800000 } from './1795960800000-repository-access.js';
import { InstallationWebhooks1795968000000 } from './1795968000000-installation-webhooks.js';
import { UnfinishedScans1796054400000 } from './1796054400000-unfinished-scans.js';
import { SingleRunningScan1796140800000 } from './1796140800000-single-running-scan.js';
import { ScanRules1796227200000 } from './1796227200000-scan-rules.js';

/** All migrations in chronological order. Add every generated migration here. */
export const MIGRATIONS: (new () => MigrationInterface)[] = [
  InitialSchema1795955051225,
  RepositoryAccess1795960800000,
  InstallationWebhooks1795968000000,
  UnfinishedScans1796054400000,
  SingleRunningScan1796140800000,
  ScanRules1796227200000,
];
