/** Names of the BullMQ queues. Job payloads carry only identifiers, never file contents or secrets. */
export const QueueName = {
  ScanInitial: 'scan-initial',
  ScanIncremental: 'scan-incremental',
  InstallationSync: 'installation-sync',
  WebhookDelivery: 'webhook-delivery',
  Maintenance: 'maintenance',
} as const;

export type QueueName = (typeof QueueName)[keyof typeof QueueName];
