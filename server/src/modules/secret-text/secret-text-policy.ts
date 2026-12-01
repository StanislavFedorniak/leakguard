import { createDetector, patternLiterals } from '@leakguard/detector';
import { Injectable } from '@nestjs/common';

/**
 * Texts of users are stored as they are, so a pasted secret would defeat the rule that secrets never
 * are. Catches what the built-in rules recognize; a plain word cannot be told from a password.
 */
@Injectable()
export class SecretTextPolicy {
  private readonly detector = createDetector();

  containsSecret(text: string): boolean {
    const { detections, skipped } = this.detector.scan({ path: 'text', content: text });
    return detections.length > 0 || skipped !== null;
  }

  /** A pattern that describes secrets is fine, unless it spells one out. */
  patternContainsSecret(pattern: string): boolean {
    return this.containsSecret(patternLiterals(pattern));
  }
}
