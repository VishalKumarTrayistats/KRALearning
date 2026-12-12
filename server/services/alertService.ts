/**
 * Server-side Slack & webhook alert dispatcher with strict SSRF protection.
 */

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/,
  /^\[?fc/i,
  /^\[?fd/i,
  /^\[?fe80:/i,
  /\.local$/i,
  /\.internal$/i,
  /\.localhost$/i,
];

/**
 * Validates that an alert webhook URL uses HTTPS and targets a public external host
 * (blocks localhost, private RFC1918/link-local ranges, and cloud metadata endpoints).
 */
export function isSafeAlertWebhookUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;

  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes('.')) return false;

  for (const pattern of PRIVATE_HOST_PATTERNS) {
    if (pattern.test(host)) return false;
  }

  return true;
}

export interface AlertPayloadInput {
  webhookUrl: string;
  title: string;
  repoName: string;
  prNumber?: number;
  qualityScore?: number;
  criticalCount?: number;
  highCount?: number;
  summary: string;
  githubUrl?: string;
}

export async function dispatchAlertWebhook(input: AlertPayloadInput): Promise<{
  ok: boolean;
  status: number;
  message: string;
}> {
  if (!isSafeAlertWebhookUrl(input.webhookUrl)) {
    throw new Error(
      'Invalid webhook URL. Use a valid HTTPS webhook endpoint (such as https://hooks.slack.com/services/...).',
    );
  }

  const scoreLine =
    typeof input.qualityScore === 'number' ? `Quality Score: *${input.qualityScore}/100*` : '';
  const severityLine =
    typeof input.criticalCount === 'number' || typeof input.highCount === 'number'
      ? `Critical: *${input.criticalCount ?? 0}* | High: *${input.highCount ?? 0}*`
      : '';
  const prTag = input.prNumber ? ` (#${input.prNumber})` : '';
  const fallbackText = `[AI Code Reviewer] ${input.title} — ${input.repoName}${prTag}${scoreLine ? ` | ${scoreLine}` : ''}`;

  const body = {
    text: fallbackText,
    blocks: [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: `AI Code Reviewer: ${input.title}`.slice(0, 140),
          emoji: false,
        },
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: [
            `*Repository:* \`${input.repoName}\`${prTag}`,
            scoreLine,
            severityLine,
            input.summary.slice(0, 900),
            input.githubUrl ? `<${input.githubUrl}|View on GitHub>` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        },
      },
    ],
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch(input.webhookUrl.trim(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'AI-Code-Reviewer-AlertBot',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: `Webhook endpoint returned HTTP ${res.status}.`,
      };
    }

    return {
      ok: true,
      status: res.status,
      message: 'Alert delivered successfully.',
    };
  } finally {
    clearTimeout(timer);
  }
}
