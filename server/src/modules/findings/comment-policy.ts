import { createDetector } from '@leakguard/detector';
import { Injectable } from '@nestjs/common';

/**
 * Comments are stored as they are, so a pasted secret would defeat the rule that secrets never
 * are. Catches what the built-in rules recognize; a plain word cannot be told from a password.
 */
@Injectable()
export class CommentPolicy {
  private readonly detector = createDetector({});

  containsSecret(comment: string): boolean {
    const { detections, skipped } = this.detector.scan({ path: 'comment', content: comment });
    return detections.length > 0 || skipped !== null;
  }
}
