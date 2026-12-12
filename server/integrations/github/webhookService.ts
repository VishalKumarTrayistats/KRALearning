import crypto from 'crypto';
import type { WebhookDelivery } from '../../../shared/types.ts';

/**
 * Computes GitHub-compatible HMAC-SHA256 webhook signature (`sha256=<hex>`).
 */
export function computeGitHubSignature(rawBody: string | Buffer, secret: string): string {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(rawBody);
  return `sha256=${hmac.digest('hex')}`;
}

/**
 * Constant-time verification of `X-Hub-Signature-256` against raw request bytes.
 */
export function verifyGitHubSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader || !secret || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const expected = computeGitHubSignature(rawBody, secret);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(signatureHeader, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Idempotent delivery deduplication store backed by delivery IDs.
 * Prevents duplicate review jobs when GitHub retries webhook deliveries.
 */
export class WebhookDeduplicationStore {
  private seenIds = new Set<string>();
  private recentDeliveries: WebhookDelivery[] = [];
  private readonly maxHistory: number;
  private readonly maxSeenIds: number;

  constructor(maxHistory = 100, maxSeenIds = Math.max(500, maxHistory * 20)) {
    this.maxHistory = Math.max(10, maxHistory);
    this.maxSeenIds = Math.max(2, maxSeenIds);
  }

  hasProcessed(deliveryId: string): boolean {
    return this.seenIds.has(deliveryId);
  }

  getSeenIdsCount(): number {
    return this.seenIds.size;
  }

  record(delivery: WebhookDelivery): { duplicate: boolean; delivery: WebhookDelivery } {
    if (this.seenIds.has(delivery.deliveryId)) {
      // Refresh LRU insertion order for repeated delivery IDs
      this.seenIds.delete(delivery.deliveryId);
      this.seenIds.add(delivery.deliveryId);
      const dupRecord: WebhookDelivery = {
        ...delivery,
        status: 'duplicate_ignored',
      };
      this.recentDeliveries.unshift(dupRecord);
      if (this.recentDeliveries.length > this.maxHistory) {
        this.recentDeliveries.pop();
      }
      return { duplicate: true, delivery: dupRecord };
    }

    if (delivery.signatureVerified) {
      this.seenIds.add(delivery.deliveryId);
      if (this.seenIds.size > this.maxSeenIds) {
        const oldestId = this.seenIds.values().next().value;
        if (oldestId !== undefined) {
          this.seenIds.delete(oldestId);
        }
      }
    }
    this.recentDeliveries.unshift(delivery);
    if (this.recentDeliveries.length > this.maxHistory) {
      this.recentDeliveries.pop();
    }
    return { duplicate: false, delivery };
  }

  listRecent(limit = 25): WebhookDelivery[] {
    return this.recentDeliveries.slice(0, limit);
  }
}

export const webhookStore = new WebhookDeduplicationStore(100);
