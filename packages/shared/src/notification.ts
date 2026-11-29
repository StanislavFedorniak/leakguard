export const NOTIFICATION_TYPES = [
  'new_finding',
  'finding_reopened',
  'scan_completed',
  'scan_failed',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
