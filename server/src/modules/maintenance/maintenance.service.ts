import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { GITHUB_APP_CLIENT, type GitHubAppClient } from '../github/github-app-client.js';
import { InstallationSyncQueue } from '../installations/installation-sync.queue.js';
import { ScanQueue } from '../scans/scan.queue.js';
import { ScanScheduler } from '../scans/scan-scheduler.service.js';
import { WebhookDeliveryQueue } from '../webhooks/webhook-delivery.queue.js';

/** Enough for the worker to take a delivery that was queued normally. */
const STUCK_AFTER = '1 minute';
const STUCK_LIMIT = 100;
/** How long the data of an uninstalled app and the received webhooks are kept. */
const RETENTION = '30 days';

@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly deliveryQueue: WebhookDeliveryQueue,
    private readonly syncQueue: InstallationSyncQueue,
    private readonly scans: ScanScheduler,
    private readonly scanQueue: ScanQueue,
    @Inject(GITHUB_APP_CLIENT) private readonly github: GitHubAppClient,
  ) {}

  /** Queues the deliveries that were stored but did not reach the queue or were lost in it. */
  async requeueStuckDeliveries(): Promise<void> {
    const rows: { deliveryId: string }[] = await this.dataSource.query(
      `SELECT delivery_id AS "deliveryId" FROM webhook_delivery
       WHERE status = 'received' AND created_at < now() - $1::interval
       ORDER BY created_at LIMIT $2`,
      [STUCK_AFTER, STUCK_LIMIT],
    );
    await this.deliveryQueue.add(rows.map(({ deliveryId }) => deliveryId));
  }

  /** The same for scans. Those that are in the queue already are not added twice. */
  async requeueStuckScans(): Promise<void> {
    await this.scanQueue.addOrThrow(await this.scans.findUnfinished());
  }

  /**
   * Reconciles everything. GitHub does not repeat webhooks, so those sent while the API was down
   * are lost. Our own list is needed too: it has the installations that are gone.
   */
  async reconcileInstallations(): Promise<void> {
    const reported = await this.github.listInstallationIds();
    const known: { githubId: string }[] = await this.dataSource.query(
      `SELECT github_id AS "githubId" FROM installation WHERE deleted_at IS NULL`,
    );
    const ids = new Set([...reported, ...known.map(({ githubId }) => githubId)]);
    await this.syncQueue.addOrThrow([...ids]);
  }

  /**
   * Erases what is past the retention period. A repository that has moved to a new installation
   * of the same account no longer belongs to the old one and is not touched by the cascade.
   */
  async purge(): Promise<void> {
    const [, installations]: [unknown[], number] = await this.dataSource.query(
      `DELETE FROM installation WHERE deleted_at < now() - $1::interval`,
      [RETENTION],
    );
    const [, deliveries]: [unknown[], number] = await this.dataSource.query(
      `DELETE FROM webhook_delivery WHERE created_at < now() - $1::interval`,
      [RETENTION],
    );
    this.logger.log(`Purged ${installations} installations, ${deliveries} webhook deliveries`);
  }
}
