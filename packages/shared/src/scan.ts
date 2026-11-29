export const SCAN_TYPES = ['initial', 'incremental', 'manual'] as const;

export type ScanType = (typeof SCAN_TYPES)[number];

/** `queued` → `running` → `completed` | `failed`. */
export const SCAN_STATUSES = ['queued', 'running', 'completed', 'failed'] as const;

export type ScanStatus = (typeof SCAN_STATUSES)[number];
