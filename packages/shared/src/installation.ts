export const ACCOUNT_TYPES = ['user', 'organization'] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

/** `owner` manages rules and scans, `member` views findings and changes their status. */
export const MEMBER_ROLES = ['owner', 'member'] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];

/** Item of `GET /api/v1/installations`. */
export interface InstallationSummary {
  id: string;
  accountLogin: string;
  accountType: AccountType;
  role: MemberRole;
  suspended: boolean;
  /** The worker has not read the repositories yet, so the role may still be raised. */
  syncing: boolean;
}

export interface InstallationList {
  items: InstallationSummary[];
  /** Page of GitHub where the app is installed or its repositories are changed. */
  installUrl: string;
}
