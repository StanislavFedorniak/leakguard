export const ACCOUNT_TYPES = ['user', 'organization'] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

/** `owner` manages rules and scans, `member` views findings and changes their status. */
export const MEMBER_ROLES = ['owner', 'member'] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];
