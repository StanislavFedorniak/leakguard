import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { QueueName } from '../../queue/queue.constants.js';
import { MaintenanceService } from './maintenance.service.js';

/** Cron expressions, in UTC. */
const SCHEDULE = {
  'requeue-deliveries': '* * * * *',
  'requeue-scans': '* * * * *',
  'reconcile-installations': '0 3 * * *',
  purge: '30 3 * * *',
} as const;

@Processor(QueueName.Maintenance)
export class MaintenanceProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(MaintenanceProcessor.name);
  private readonly tasks: ReadonlyMap<string, () => Promise<void>>;

  constructor(
    maintenance: MaintenanceService,
    @InjectQueue(QueueName.Maintenance) private readonly queue: Queue,
  ) {
    super();
    const tasks: Record<keyof typeof SCHEDULE, () => Promise<void>> = {
      'requeue-deliveries': () => maintenance.requeueStuckDeliveries(),
      'requeue-scans': () => maintenance.requeueStuckScans(),
      'reconcile-installations': () => maintenance.reconcileInstallations(),
      purge: () => maintenance.purge(),
    };
    this.tasks = new Map(Object.entries(tasks));
  }

  /** The schedule lives in Redis and is replaced by its id, so several workers share one. */
  async onApplicationBootstrap(): Promise<void> {
    for (const [task, pattern] of Object.entries(SCHEDULE)) {
      await this.queue.upsertJobScheduler(task, { pattern, tz: 'UTC' }, { name: task });
    }
  }

  async process(job: Job): Promise<void> {
    try {
      await this.tasks.get(job.name)?.();
    } catch (error) {
      this.logger.warn(
        `Task ${job.name} failed: ${error instanceof Error ? error.name : 'unknown'}`,
      );
      throw error;
    }
  }
}
