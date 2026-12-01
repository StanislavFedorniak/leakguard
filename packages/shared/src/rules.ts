import type { CredentialClass } from './credential.js';
import type { MemberRole } from './installation.js';

export const CUSTOM_RULE_NAME_MAX_LENGTH = 100;
export const CUSTOM_RULE_KEYWORD_MIN_LENGTH = 2;
export const CUSTOM_RULE_KEYWORD_MAX_LENGTH = 64;
export const MAX_CUSTOM_RULE_KEYWORDS = 10;
/** Per installation. */
export const MAX_CUSTOM_RULES = 20;
/** Per installation, including those of single repositories. */
export const MAX_IGNORE_PATHS = 100;

/** A rule of the engine. The ones that check configuration files have no category. */
export interface BuiltinRuleItem {
  id: string;
  category: string | null;
  enabled: boolean;
}

/** Body of `PUT .../rules/builtin/:ruleId`. */
export interface SetBuiltinRule {
  enabled: boolean;
}

/** Body of `POST .../custom-rules` and `PUT .../custom-rules/:id`. */
export interface SaveCustomRule {
  name: string;
  pattern: string;
  caseInsensitive: boolean;
  confidence: number;
  keywords: string[];
  credentialClass: CredentialClass;
  enabled: boolean;
}

export interface CustomRuleItem extends SaveCustomRule {
  id: string;
}

/** Body of `POST .../ignore-paths`. */
export interface AddIgnorePath {
  /** In `.gitignore` syntax. */
  pattern: string;
  /** Missing: all repositories of the installation. */
  repositoryId?: string;
}

export interface IgnorePathItem {
  id: string;
  pattern: string;
  /** Null: all repositories of the installation. */
  repositoryId: string | null;
  repositoryFullName: string | null;
}

/** Response of `GET /api/v1/installations/:installationId/rules`. */
export interface RuleSettings {
  /** `owner` may change the rules. */
  role: MemberRole;
  builtinRules: BuiltinRuleItem[];
  customRules: CustomRuleItem[];
  /** In the order they apply: a later pattern may negate an earlier one. */
  ignorePaths: IgnorePathItem[];
  /** Visible repositories whose last scan used other rules; `scanning` have an active scan. */
  outdated: { total: number; scanning: number };
}

/** Response of `POST /api/v1/installations/:installationId/rescans`. */
export interface RescanResult {
  scheduled: number;
}
