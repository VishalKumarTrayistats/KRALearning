import type { OrganizationSettings } from '../../shared/types';

export const LOCAL_PREFS_KEY = 'ai_code_reviewer_prefs_v1';
export const LOCAL_LEARNED_RULES_KEY = 'ai_code_reviewer_learned_rules_v1';
export const LOCAL_RECOMMENDATION_DECISIONS_KEY = 'ai_code_reviewer_recommendation_decisions_v1';
export const LOCAL_BRANCH_HEALTH_KEY = 'ai_code_reviewer_branch_health_v1';
export const LOCAL_REPO_AUDITS_KEY = 'ai_code_reviewer_repo_audits_v1';
export const LOCAL_PR_CHATS_KEY = 'ai_code_reviewer_pr_chats_v1';
export const LOCAL_SCHEDULES_KEY = 'ai_code_reviewer_branch_schedules_v1';

export type PersistedLocalPrefs = Pick<
  OrganizationSettings,
  | 'customReviewGuidelines'
  | 'slackWebhookUrl'
  | 'enableTwoPassVerification'
  | 'minConfidenceThreshold'
  | 'useGitHubCommitSuggestions'
>;

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned || `id-${Date.now()}`;
}

export function loadLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveLocalJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalPrefs(): Partial<PersistedLocalPrefs> {
  const parsed = loadLocalJson<Record<string, unknown>>(LOCAL_PREFS_KEY, {});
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

export function saveLocalPrefs(prefs: PersistedLocalPrefs): void {
  saveLocalJson(LOCAL_PREFS_KEY, prefs);
}
