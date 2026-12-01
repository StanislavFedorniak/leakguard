import type { ScanSummary } from '@leakguard/shared';
import type { Scan } from './scan.entity.js';

export function toScanSummary(scan: Scan): ScanSummary {
  return {
    id: scan.id,
    repositoryId: scan.repositoryId,
    type: scan.type,
    status: scan.status,
    headSha: scan.headSha,
    filesTotal: scan.filesTotal,
    filesScanned: scan.filesScanned,
    filesSkipped: scan.filesSkipped,
    filesTruncated: scan.filesTruncated,
    commitsScanned: scan.commitsScanned,
    newFindings: scan.newFindings,
    errorCode: scan.errorCode,
    createdAt: scan.createdAt.toISOString(),
    startedAt: scan.startedAt?.toISOString() ?? null,
    finishedAt: scan.finishedAt?.toISOString() ?? null,
  };
}
