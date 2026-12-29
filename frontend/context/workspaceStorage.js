
export const LOCAL_PREFS_KEY = 'ai_code_reviewer_prefs_v1';
export const LOCAL_LEARNED_RULES_KEY = 'ai_code_reviewer_learned_rules_v1';
export const LOCAL_RECOMMENDATION_DECISIONS_KEY = 'ai_code_reviewer_recommendation_decisions_v1';
export const LOCAL_BRANCH_HEALTH_KEY = 'ai_code_reviewer_branch_health_v1';
export const LOCAL_REPO_AUDITS_KEY = 'ai_code_reviewer_repo_audits_v1';
export const LOCAL_PR_CHATS_KEY = 'ai_code_reviewer_pr_chats_v1';
export const LOCAL_SCHEDULES_KEY = 'ai_code_reviewer_branch_schedules_v1';
export const LOCAL_BRAIN_TECHS_KEY = 'ai_code_reviewer_brain_techs_v1';
export const LOCAL_BRAIN_RULES_KEY = 'ai_code_reviewer_brain_rules_v1';
export const LOCAL_BRAIN_TIPS_KEY = 'ai_code_reviewer_brain_tips_v1';

export function sanitizeFirestoreId(raw) {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned || `id-${Date.now()}`;
}

/**
 * TEMPORARY SESSION CACHE ONLY — NOT A DATABASE.
 * Permanent storage lives exclusively in Supabase PostgreSQL (`app_kv_snapshots` & `rag_document_chunks`).
 * Domain caches use `sessionStorage` so they vanish automatically when the browser tab closes.
 */
export function loadLocalJson(key, fallback) {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function saveLocalJson(key, value) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalPrefs() {
  const parsed = loadLocalJson(LOCAL_PREFS_KEY, {});
  return {
    customReviewGuidelines:
      typeof parsed?.customReviewGuidelines === 'string'
        ? parsed.customReviewGuidelines
        : undefined,
    slackWebhookUrl:
      typeof parsed?.slackWebhookUrl === 'string' ? parsed.slackWebhookUrl : undefined,
    enableTwoPassVerification:
      typeof parsed?.enableTwoPassVerification === 'boolean'
        ? parsed.enableTwoPassVerification
        : undefined,
    minConfidenceThreshold:
      typeof parsed?.minConfidenceThreshold === 'number'
        ? parsed.minConfidenceThreshold
        : undefined,
    useGitHubCommitSuggestions:
      typeof parsed?.useGitHubCommitSuggestions === 'boolean'
        ? parsed.useGitHubCommitSuggestions
        : undefined,
  };
}

export function saveLocalPrefs(prefs) {
  saveLocalJson(LOCAL_PREFS_KEY, prefs);
}
