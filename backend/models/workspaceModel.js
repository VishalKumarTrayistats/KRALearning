import { vectorRagStore } from '../services/vectorRagService.js';

/**
 * ============================================================================
 * MVC LAYER: MODEL (`backend/models/workspaceModel.js`)
 * ============================================================================
 * Handles all Supabase PostgreSQL SQL queries and transactions for:
 * - `app_kv_snapshots` (`store_key = 'workspace_state'`)
 * - `repositories`
 * - `pull_requests`
 * - `review_findings`
 * Falls back cleanly to in-memory state when `SUPABASE_DB_URL` is unset.
 */

let fallbackWorkspaceState = null;

export async function getWorkspaceState() {
  if (!vectorRagStore.pool) {
    return { backend: 'in_memory', state: fallbackWorkspaceState, updatedAt: null };
  }
  const result = await vectorRagStore.pool.query(
    'SELECT payload, updated_at FROM app_kv_snapshots WHERE store_key = $1 LIMIT 1',
    ['workspace_state'],
  );
  return {
    backend: 'supabase_postgres',
    state: result.rows[0]?.payload || null,
    updatedAt: result.rows[0]?.updated_at || null,
  };
}

export async function saveWorkspaceState(payload) {
  if (!vectorRagStore.pool) {
    fallbackWorkspaceState = payload;
    return { backend: 'in_memory', saved: true };
  }

  const client = await vectorRagStore.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO app_kv_snapshots (store_key, payload, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (store_key) DO UPDATE SET
         payload = EXCLUDED.payload,
         updated_at = NOW()`,
      ['workspace_state', JSON.stringify(payload)],
    );

    const repos = Array.isArray(payload.repositories) ? payload.repositories : [];
    const knownRepoIds = new Set();
    for (const r of repos) {
      if (!r?.id || !r?.fullName) continue;
      const repoId = String(r.id).slice(0, 128);
      const fullName = String(r.fullName).slice(0, 256);
      await client.query(
        `INSERT INTO repositories (id, org_id, full_name, default_branch, language, quality_threshold, auto_review, status, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
         ON CONFLICT (full_name) DO UPDATE SET
           default_branch = EXCLUDED.default_branch,
           language = EXCLUDED.language,
           quality_threshold = EXCLUDED.quality_threshold,
           auto_review = EXCLUDED.auto_review,
           status = EXCLUDED.status,
           updated_at = NOW()`,
        [
          repoId,
          'default-org',
          fullName,
          String(r.defaultBranch || 'main').slice(0, 128),
          String(r.language || 'TypeScript').slice(0, 64),
          Math.max(0, Math.min(100, Number(r.qualityThreshold ?? 80))),
          r.autoReview !== false,
          String(r.status || 'connected').slice(0, 32),
        ],
      );
      knownRepoIds.add(repoId);
    }

    const prs = Array.isArray(payload.pullRequests) ? payload.pullRequests : [];
    const knownPrIds = new Set();
    for (const pr of prs) {
      const prId = pr?.id ? String(pr.id).slice(0, 128) : '';
      const repoId = pr?.repoId ? String(pr.repoId).slice(0, 128) : '';
      if (!prId || !repoId || !knownRepoIds.has(repoId)) continue;
      await client.query(
        `INSERT INTO pull_requests (id, repo_id, pr_number, title, author, source_branch, target_branch, quality_score, review_status, ai_summary, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title,
           quality_score = EXCLUDED.quality_score,
           review_status = EXCLUDED.review_status,
           ai_summary = EXCLUDED.ai_summary,
           updated_at = NOW()`,
        [
          prId,
          repoId,
          Number(pr.prNumber || 0),
          String(pr.title || 'Pull Request'),
          String(pr.authorName || pr.author || 'Developer').slice(0, 128),
          String(pr.sourceBranch || 'feature').slice(0, 128),
          String(pr.targetBranch || 'main').slice(0, 128),
          Math.max(0, Math.min(100, Math.round(Number(pr.qualityScore || 0)))),
          String(pr.reviewStatus || 'pending').slice(0, 32),
          String(pr.aiSummary || ''),
        ],
      );
      knownPrIds.add(prId);
    }

    const findings = Array.isArray(payload.findings) ? payload.findings : [];
    for (const f of findings) {
      const fId = f?.id ? String(f.id).slice(0, 128) : '';
      const prId = f?.prId ? String(f.prId).slice(0, 128) : '';
      if (!fId || !prId || !knownPrIds.has(prId)) continue;
      await client.query(
        `INSERT INTO review_findings (id, pr_id, repo_id, severity, category, title, description, file_path, line_number, status, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO UPDATE SET
           severity = EXCLUDED.severity,
           status = EXCLUDED.status,
           description = EXCLUDED.description`,
        [
          fId,
          prId,
          String(f.repoId || '').slice(0, 128),
          String(f.severity || 'medium').slice(0, 32),
          String(f.category || 'maintainability').slice(0, 64),
          String(f.title || 'Finding'),
          String(f.description || ''),
          String(f.filePath || '').slice(0, 512),
          Number.isFinite(Number(f.lineNumber)) ? Number(f.lineNumber) : null,
          String(f.status || 'open').slice(0, 32),
          String(f.source || 'static_analysis').slice(0, 32),
        ],
      );
    }

    await client.query('COMMIT');
    return { backend: 'supabase_postgres', saved: true };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function clearWorkspaceState() {
  if (vectorRagStore.pool) {
    await vectorRagStore.pool.query('DELETE FROM review_findings');
    await vectorRagStore.pool.query('DELETE FROM pull_requests');
    await vectorRagStore.pool.query('DELETE FROM repositories');
    await vectorRagStore.pool.query('DELETE FROM app_kv_snapshots WHERE store_key = $1', [
      'workspace_state',
    ]);
  }
  fallbackWorkspaceState = null;
  return { cleared: true };
}
