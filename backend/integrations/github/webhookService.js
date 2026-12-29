import crypto from 'crypto';

/**
 * Computes GitHub-compatible HMAC-SHA256 webhook signature (`sha256=<hex>`).
 */
export function computeGitHubSignature(rawBody, secret) {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(rawBody);
  return `sha256=${hmac.digest('hex')}`;
}

/**
 * TECHNOLOGY: HMAC-SHA256 + Constant-Time Comparison (`crypto.timingSafeEqual`)
 * USE: Proves incoming webhooks genuinely came from GitHub and weren't tampered with
 *      in transit. Using `timingSafeEqual` prevents timing side-channel attacks when
 *      comparing `X-Hub-Signature-256` against the expected digest.
 */
export function verifyGitHubSignature(
  rawBody,
  signatureHeader,
  secret,
) {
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
 * TECHNOLOGY: Idempotent Event Deduplication (Bounded Delivery-ID Set)
 * USE: Prevents duplicate AI review jobs (and wasted LLM tokens) when GitHub
 *      retries webhook deliveries during network timeouts.
 */
export class WebhookDeduplicationStore {
  seenIds = new Set();
  recentDeliveries = [];
  maxHistory;
  maxSeenIds;

  constructor(maxHistory = 100, maxSeenIds = Math.max(500, maxHistory * 20)) {
    this.maxHistory = Math.max(10, maxHistory);
    this.maxSeenIds = Math.max(2, maxSeenIds);
  }

  hasProcessed(deliveryId) {
    return this.seenIds.has(deliveryId);
  }

  getSeenIdsCount() {
    return this.seenIds.size;
  }

  record(delivery) {
    if (this.seenIds.has(delivery.deliveryId)) {
      // Refresh LRU insertion order for repeated delivery IDs
      this.seenIds.delete(delivery.deliveryId);
      this.seenIds.add(delivery.deliveryId);
      const dupRecord = {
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

  listRecent(limit = 25) {
    return this.recentDeliveries.slice(0, limit);
  }
}

export const webhookStore = new WebhookDeduplicationStore(100);
