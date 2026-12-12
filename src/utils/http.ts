export interface ApiJsonPayload<T = unknown> {
  ok?: boolean;
  data?: T;
  error?: string;
  message?: string;
  [key: string]: unknown;
}

function extractHtmlTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return '';
  return match[1].replace(/\s+/g, ' ').trim().slice(0, 120);
}

function describeHtmlGatewayError(status: number, statusText: string, html: string): string {
  const title = extractHtmlTitle(html);
  const titlePart = title ? ` (${title})` : '';

  if (status === 413) {
    return `Request payload was too large for the gateway (HTTP 413${titlePart}). Try scanning a smaller diff or fewer files.`;
  }
  if (status === 502 || status === 503) {
    return `Backend service is temporarily unavailable or restarting (HTTP ${status}${titlePart}). Please wait a moment and try again.`;
  }
  if (status === 504) {
    return `Repository scan timed out at the gateway before finishing (HTTP 504${titlePart}). Large repositories may need a smaller PR or branch target.`;
  }
  if (status === 401 || status === 403) {
    return `Request was blocked by an authentication or proxy gate (HTTP ${status}${titlePart}).`;
  }
  if (status >= 400) {
    return `Server returned an HTML error page instead of JSON (HTTP ${status}${statusText ? ` ${statusText}` : ''}${titlePart}).`;
  }
  return `Server returned an unexpected HTML page instead of API JSON${titlePart}. The API route may not exist or the server is reloading.`;
}

/**
 * Safely parses a Fetch API Response that is expected to be JSON.
 * Never throws `Unexpected token '<', "<!doctype "... is not valid JSON` when an upstream
 * proxy, gateway timeout (502/504), or SPA fallback serves HTML instead of JSON.
 */
export async function safeReadJson<T = Record<string, unknown>>(
  res: Pick<Response, 'ok' | 'status' | 'statusText' | 'headers' | 'text'>,
): Promise<ApiJsonPayload<T>> {
  const contentType = (res.headers?.get?.('content-type') || '').toLowerCase();
  let rawText = '';

  try {
    rawText = await res.text();
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Failed to read server response (HTTP ${res.status}): ${err.message}`
          : `Failed to read server response (HTTP ${res.status}).`,
    };
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return res.ok
      ? { ok: true }
      : {
          ok: false,
          error: `Empty response from server (HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}).`,
        };
  }

  const looksLikeHtml =
    contentType.includes('text/html') ||
    /^<!doctype\s+html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed) ||
    trimmed.startsWith('<');

  if (looksLikeHtml) {
    return {
      ok: false,
      error: describeHtmlGatewayError(res.status, res.statusText || '', trimmed),
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as ApiJsonPayload<T>;
    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
    return { ok: res.ok, data: parsed as unknown as T };
  } catch {
    const preview = trimmed.replace(/\s+/g, ' ').slice(0, 160);
    return {
      ok: false,
      error: `Invalid non-JSON response from server (HTTP ${res.status}): ${preview}`,
    };
  }
}
