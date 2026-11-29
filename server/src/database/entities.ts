import { FindingOccurrence } from '../modules/findings/finding-occurrence.entity.js';
import { FindingStatusChange } from '../modules/findings/finding-status-change.entity.js';
import { Finding } from '../modules/findings/finding.entity.js';
import { InstallationMember } from '../modules/installations/installation-member.entity.js';
import { Installation } from '../modules/installations/installation.entity.js';
import { Notification } from '../modules/notifications/notification.entity.js';
import { RepositoryAccess } from '../modules/repositories/repository-access.entity.js';
import { RepositoryEntity } from '../modules/repositories/repository.entity.js';
import { CustomRule } from '../modules/rules/custom-rule.entity.js';
import { IgnorePath } from '../modules/rules/ignore-path.entity.js';
import { RuleOverride } from '../modules/rules/rule-override.entity.js';
import { ScannedCommit } from '../modules/scans/scanned-commit.entity.js';
import { Scan } from '../modules/scans/scan.entity.js';
import { User } from '../modules/users/user.entity.js';
import { WebhookDelivery } from '../modules/webhooks/webhook-delivery.entity.js';

/** Listed explicitly: file globs differ between the build output and the test runner. */
export const ENTITIES = [
  User,
  Installation,
  InstallationMember,
  RepositoryEntity,
  RepositoryAccess,
  Scan,
  ScannedCommit,
  Finding,
  FindingOccurrence,
  FindingStatusChange,
  CustomRule,
  RuleOverride,
  IgnorePath,
  Notification,
  WebhookDelivery,
];
