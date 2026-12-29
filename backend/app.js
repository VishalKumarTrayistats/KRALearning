import './bootstrapEnv.js';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { apiRouter } from './routes/apiRouter.js';
import { getProviderHealth } from './integrations/gemini/geminiReviewService.js';
import {
  buildGitHubSessionCookieHeader,
  consumeOAuthState,
  createGitHubSession,
  exchangeGitHubCode,
  getGitHubSession,
  isOAuthRequestHttps,
  parseCookieValue,
  recordCompletedOAuthPollError,
  recordCompletedOAuthPollSuccess,
  syncGitHubRateLimit,
} from './integrations/github/githubOAuthService.js';
import { reviewQueue } from './jobs/reviewQueue.js';
import { durableMemoryStore } from './services/durableMemoryStore.js';
import { geminiQuotaGovernor, githubQuotaGovernor } from './services/quotaGovernor.js';

async function startServer() {
  await durableMemoryStore.hydrate();
  const app = express();
  const PORT = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);

  // Security headers compatible with iframe preview rendering
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
    }),
  );

  // Strict CORS allowlist (never wildcard with credentials)
  const extraCorsOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  const allowedOrigins = new Set(
    [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:4173',
      'http://127.0.0.1:4173',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      process.env.FRONTEND_URL,
      process.env.APP_URL,
      ...extraCorsOrigins,
    ].filter((v) => Boolean(v)),
  );
  const isLocalDevOrigin = (origin) =>
    process.env.NODE_ENV !== 'production' &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);

  app.use(
    cors({
      origin(origin, callback) {
        if (
          !origin ||
          allowedOrigins.has(origin) ||
          isLocalDevOrigin(origin) ||
          origin.endsWith('.run.app')
        ) {
          callback(null, true);
        } else {
          callback(new Error('Origin not allowed by CORS policy'));
        }
      },
      credentials: true,
    }),
  );

  // Capture rawBody buffer for GitHub webhook HMAC-SHA256 verification
  app.use(
    express.json({
      limit: '4mb',
      verify: (req, _res, buf) => {
        (req).rawBody = buf;
      },
    }),
  );

  // Tiered rate limiting:
  // - Async queue ingestion & webhooks accept high burst rates (governed by bounded queue + backpressure)
  // - Standard synchronous endpoints keep strict abuse protection
  const asyncQueueIngestionLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 6000, // up to 100 req/sec burst into bounded async queue
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Ingestion rate limit exceeded, please retry shortly.' },
  });
  const standardApiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 240,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Too many requests, please retry shortly.' },
    skip: (req) =>
      req.path === '/reviews/enqueue' ||
      req.path === '/github/analyze-async' ||
      req.path === '/webhooks/github' ||
      req.path.startsWith('/jobs'),
  });
  app.use('/api/v1/reviews/enqueue', asyncQueueIngestionLimiter);
  app.use('/api/v1/github/analyze-async', asyncQueueIngestionLimiter);
  app.use('/api/v1/webhooks/github', asyncQueueIngestionLimiter);
  app.use('/api/v1/jobs', asyncQueueIngestionLimiter);
  app.use('/api/v1', standardApiLimiter);

  // Observability health probes
  app.get('/health', async (req, res) => {
    const authHeader = req.headers.authorization;
    const bearerSession =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : undefined;
    const sessionId =
      bearerSession && bearerSession.length >= 16
        ? bearerSession
        : parseCookieValue(req.headers.cookie, 'gh_session');
    const session = getGitHubSession(sessionId);

    if (req.query.sync === 'true') {
      await syncGitHubRateLimit(session?.accessToken, true);
    }
    const aiHealth = getProviderHealth(reviewQueue.getDepth(), reviewQueue.getProcessedCount());
    const gh = githubQuotaGovernor.getSnapshot(session?.accessToken);
    const gm = geminiQuotaGovernor.getSnapshot();
    res.json({
      status: 'ok',
      service: 'ai-code-reviewer',
      timestamp: new Date().toISOString(),
      geminiLiveStatus: {
        source: gm.source,
        upstreamQuotaApiSupported: gm.upstreamQuotaApiSupported,
        requestsLastMinute: gm.requestsLastMinute,
        actualTokensLastMinute: gm.actualTokensLastMinute,
        totalRequestsObserved: gm.totalRequestsObserved,
        totalTokensObserved: gm.totalPromptTokensObserved + gm.totalOutputTokensObserved,
        rateLimited: gm.rateLimited,
        cooldownUntil: gm.cooldownUntil,
        lastResponseAt: gm.lastResponseAt,
      },
      githubReqLimit: {
        synced: gh.synced,
        source: gh.source,
        authenticated: Boolean(session?.accessToken),
        remaining: gh.remaining,
        limit: gh.limit,
        used: gh.used,
        resetAt: gh.resetAt,
        syncedAt: gh.syncedAt,
      },
      dependencies: {
        geminiConfigured: aiHealth.configured,
        queueDepth: aiHealth.queueDepth,
        queue: reviewQueue.getMetrics(),
        githubQuota: gh,
        geminiPacer: gm,
      },
    });
  });

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'alive', uptimeSec: Math.round(process.uptime()) });
  });

  app.get('/health/ready', (_req, res) => {
    res.json({
      status: 'ready',
      queueDepth: reviewQueue.getDepth(),
      processedJobs: reviewQueue.getProcessedCount(),
      queue: reviewQueue.getMetrics(),
    });
  });

  // GitHub OAuth Callback (handles both /auth/github/callback and /auth/github/callback/)
  app.get(['/auth/github/callback', '/auth/github/callback/'], async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const oauthError = typeof req.query.error_description === 'string'
      ? req.query.error_description
      : typeof req.query.error === 'string'
        ? req.query.error
        : '';

    const frontendHomeUrl =
      (process.env.FRONTEND_URL || (!isProd ? 'http://localhost:5173' : process.env.APP_URL) || '/').replace(/\/+$/, '') || '/';
    let frontendOrigin = '';
    try {
      frontendOrigin = new URL(frontendHomeUrl).origin;
    } catch {
      frontendOrigin = '';
    }

    const sendPopupHtml = (payload, heading, detail) => {
      const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
      const safeFrontendHref = frontendHomeUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      const safeFrontendOriginJson = JSON.stringify(frontendOrigin).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
      const isSuccess = payload.type === 'GITHUB_OAUTH_SUCCESS';
      const statusColor = isSuccess ? '#059669' : '#dc2626';
      const statusBg = isSuccess ? '#ecfdf5' : '#fef2f2';
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>GitHub Authorization — Trayistats Code Reviewer</title>
  </head>
  <body style="font-family:system-ui,-apple-system,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;color:#0f172a;background:#f8fafc;">
    <div style="max-width:440px;width:100%;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;box-shadow:0 12px 32px rgba(15,23,42,0.08);">
      <div style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;color:${statusColor};background:${statusBg};margin-bottom:12px;">
        ${isSuccess ? 'Authorization Complete' : 'Authorization Notice'}
      </div>
      <h2 style="margin:0 0 8px 0;font-size:18px;font-weight:700;">${heading.replace(/</g, '&lt;')}</h2>
      <p style="margin:0 0 18px 0;color:#475569;font-size:14px;line-height:1.5;">${detail.replace(/</g, '&lt;')}</p>
      <p id="fallback-note" style="display:none;margin:0 0 16px 0;padding:10px 12px;border-radius:8px;background:#f1f5f9;color:#334155;font-size:13px;line-height:1.45;">
        Your original Trayistats tab is updating automatically. You can close this window and switch back.
      </p>
      <div id="fallback-actions" style="display:none;gap:10px;flex-wrap:wrap;">
        <button id="close-tab-btn" type="button" style="padding:9px 14px;border-radius:8px;border:0;background:#0f172a;color:#ffffff;font-size:13px;font-weight:600;cursor:pointer;">
          Close Window
        </button>
        <a href="${safeFrontendHref}" style="padding:9px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#ffffff;color:#0f172a;font-size:13px;font-weight:600;text-decoration:none;">
          Open Workspace Here
        </a>
      </div>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        var extraOrigin = ${safeFrontendOriginJson};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, window.location.origin);
            if (extraOrigin && extraOrigin !== window.location.origin) {
              window.opener.postMessage(msg, extraOrigin);
            }
          }
        } catch (e) {}
        try {
          if (typeof BroadcastChannel !== 'undefined') {
            var channel = new BroadcastChannel('trayistats_github_oauth');
            channel.postMessage(msg);
            channel.close();
          }
        } catch (e) {}
        setTimeout(function () {
          try { window.close(); } catch (e) {}
        }, 250);
        setTimeout(function () {
          var note = document.getElementById('fallback-note');
          var actions = document.getElementById('fallback-actions');
          var btn = document.getElementById('close-tab-btn');
          if (note) note.style.display = 'block';
          if (actions) actions.style.display = 'flex';
          if (btn) btn.addEventListener('click', function () { window.close(); });
        }, 700);
      })();
    </script>
  </body>
</html>`);
    };

    const stateRecord = state ? consumeOAuthState(state) : null;

    if (oauthError) {
      recordCompletedOAuthPollError(stateRecord?.pollTokenHash, oauthError);
      return sendPopupHtml(
        { type: 'GITHUB_OAUTH_ERROR', error: oauthError },
        'GitHub Authorization Cancelled',
        'You can close this window and return to Trayistats Code Reviewer.',
      );
    }

    if (!code || !state) {
      return res.status(400).send('Missing OAuth code or state parameter.');
    }

    if (!stateRecord) {
      return sendPopupHtml(
        { type: 'GITHUB_OAUTH_ERROR', error: 'Invalid or expired OAuth state. Please try again.' },
        'Authorization Expired',
        'Please close this window and click Connect GitHub again.',
      );
    }

    try {
      const { accessToken, user } = await exchangeGitHubCode(code, stateRecord.redirectUri);
      const sessionId = createGitHubSession(accessToken, user);
      recordCompletedOAuthPollSuccess(stateRecord.pollTokenHash, sessionId, user);
      res.setHeader(
        'Set-Cookie',
        buildGitHubSessionCookieHeader({
          sessionId,
          isHttps: isOAuthRequestHttps(req),
        }),
      );
      return sendPopupHtml(
        { type: 'GITHUB_OAUTH_SUCCESS', user, sessionToken: sessionId },
        'GitHub Connected',
        `Authorized as @${user.login}. Returning to Trayistats Code Reviewer...`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub token exchange failed.';
      recordCompletedOAuthPollError(stateRecord.pollTokenHash, msg);
      return sendPopupHtml(
        { type: 'GITHUB_OAUTH_ERROR', error: msg },
        'GitHub Connection Failed',
        'Please close this window and check your GitHub OAuth credentials.',
      );
    }
  });

  // Versioned REST API
  app.use('/api/v1', apiRouter);

  // Never let unmatched /api/* routes fall through to Vite / SPA HTML (index.html)
  app.use('/api', (req, res) => {
    res.status(404).json({
      ok: false,
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
    });
  });

  // Centralized error handler (never leaks stack traces in production; preserves 413/400 parser errors)
  app.use((err, _req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    const statusCode =
      err.type === 'entity.too.large'
        ? 413
        : typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
          ? err.statusCode
          : typeof err.status === 'number' && err.status >= 400 && err.status < 600
            ? err.status
            : 500;
    console.error(
      JSON.stringify({
        level: 'error',
        statusCode,
        message: err.message,
        timestamp: new Date().toISOString(),
      }),
    );
    const errorMessage =
      statusCode === 413
        ? 'Request payload exceeds the 4MB API limit. Please reduce the diff or finding payload size.'
        : isProd && statusCode >= 500
          ? 'Internal server error'
          : err.message;
    res.status(statusCode).json({
      ok: false,
      error: errorMessage,
    });
  });

  app.get('/', (_req, res) => {
    res.json({
      ok: true,
      service: 'ai-code-reviewer-api',
      health: '/health',
      apiBase: '/api/v1',
    });
  });

  app.use((req, res) => {
    res.status(404).json({
      ok: false,
      error: `Route not found: ${req.method} ${req.originalUrl}`,
    });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      JSON.stringify({
        level: 'info',
        message: `AI Code Reviewer server listening on http://0.0.0.0:${PORT}`,
        env: isProd ? 'production' : 'development',
      }),
    );
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
