import crypto from 'crypto';
import { githubQuotaGovernor } from '../../services/quotaGovernor.ts';

/**
 * Quota-governed fetch wrapper for GitHub API calls:
 * - Tracks GitHub 5,000 req/hr headers, enforces concurrency & secondary point budgets,
 *   and reuses ETag 304 + single-flight responses for api.github.com GET requests.
 * - OAuth token endpoints bypass the API cache directly via globalThis.fetch.
 */
function fetch(url: string, init?: RequestInit): Promise<Response> {
  if (url.startsWith('https://api.github.com/')) {
    return githubQuotaGovernor.fetch(url, init);
  }
  return globalThis.fetch(url, init);
}

async function parseGitHubJson<T>(res: Response, context: string): Promise<T> {
  const raw = await res.text();
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(`${context}: GitHub returned an empty response (${res.status}).`);
  }
  if (/^<!doctype/i.test(trimmed) || /^<html[\s>]/i.test(trimmed) || trimmed.startsWith('<')) {
    throw new Error(
      `${context}: Upstream returned an HTML response instead of JSON (${res.status}). Check network/proxy connectivity or retry.`,
    );
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(`${context}: Invalid JSON returned by GitHub (${res.status}).`);
  }
}

export interface GitHubUserProfile {
  login: string;
  name: string | null;
  avatarUrl: string;
  htmlUrl: string;
}

export interface GitHubRepoSummary {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  private: boolean;
  defaultBranch: string;
  language: string;
  htmlUrl: string;
  updatedAt: string;
  openIssuesCount: number;
}

export interface GitHubPrSummary {
  number: number;
  title: string;
  state: string;
  draft?: boolean;
  author: string;
  sourceBranch: string;
  targetBranch: string;
  headSha?: string;
  htmlUrl: string;
  updatedAt: string;
}

export interface GitHubCodeContext {
  targetType?: 'pull_request' | 'repo_branch' | 'compare';
  title: string;
  sourceBranch: string;
  targetBranch: string;
  prNumber: number;
  githubUrl: string;
  authorName: string;
  headSha?: string;
  commits?: Array<{
    sha: string;
    message: string;
    author: string;
    timestamp: string;
  }>;
  files: Array<{
    path: string;
    status: 'added' | 'modified' | 'deleted';
    additions: number;
    deletions: number;
    patch: string;
  }>;
  surroundingFiles?: Array<{ path: string; content: string }>;
  repoConfigs?: Array<{ path: string; content: string }>;
  repoTree?: Array<{ path: string; size?: number }>;
  packageJsonRaw?: string | null;
  ciSignals?: Array<{
    name: string;
    status: string;
    conclusion: string | null;
    summary?: string;
    annotations?: Array<{
      path: string;
      startLine: number;
      level: string;
      message: string;
    }>;
  }>;
  combinedDiff: string;
  primaryFilePath: string;
}

interface PendingOAuthState {
  createdAt: number;
  redirectUri: string;
  pollTokenHash?: string;
}

interface StoredGitHubSession {
  accessToken: string;
  user: GitHubUserProfile;
  createdAt: number;
}

export type CompletedOAuthPollEntry =
  | {
      status: 'completed';
      sessionId: string;
      user: GitHubUserProfile;
      expiresAt: number;
    }
  | {
      status: 'error';
      error: string;
      expiresAt: number;
    };

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const POLL_TTL_MS = 3 * 60 * 1000; // 3 minutes
const MAX_PENDING_STATES = 1000;
const MAX_POLL_ENTRIES = 1000;
const MAX_GITHUB_SESSIONS = Math.max(50, Number(process.env.GITHUB_MAX_SESSIONS || 1000));
const MAX_RATE_LIMIT_SYNC_SCOPES = 500;

const oauthGlobalStore = globalThis as typeof globalThis & {
  __ghPendingStates?: Map<string, PendingOAuthState>;
  __ghSessions?: Map<string, StoredGitHubSession>;
  __ghCompletedPolls?: Map<string, CompletedOAuthPollEntry>;
};

const pendingStates = (oauthGlobalStore.__ghPendingStates ??= new Map<string, PendingOAuthState>());
const githubSessions = (oauthGlobalStore.__ghSessions ??= new Map<string, StoredGitHubSession>());
const completedOAuthPolls = (oauthGlobalStore.__ghCompletedPolls ??= new Map<string, CompletedOAuthPollEntry>());

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

const GITHUB_SLUG_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/;

/**
 * Validates a GitHub owner or repository name strictly to prevent path traversal or URL injection.
 */
export function isValidGitHubSlug(value: string): boolean {
  if (!GITHUB_SLUG_RE.test(value)) return false;
  if (value.includes('..')) return false;
  return true;
}

/**
 * Parses a GitHub repository input such as "owner/repo" or "https://github.com/owner/repo".
 */
export function parseGitHubRepoInput(raw: string): { owner: string; repo: string } | null {
  const trimmed = raw.trim().replace(/\/+$/, '').replace(/\.git$/i, '');
  let pathPart = trimmed;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname.toLowerCase() !== 'github.com' && parsed.hostname.toLowerCase() !== 'www.github.com') {
        return null;
      }
      pathPart = parsed.pathname.replace(/^\/+/, '');
    } catch {
      return null;
    }
  }

  const segments = pathPart.split('/').filter(Boolean);
  if (segments.length < 2) return null;
  const [owner, repo] = segments;
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) return null;
  return { owner, repo };
}

function getGitHubClientId(): string | undefined {
  const direct =
    process.env.GITHUB_CLIENT_ID?.trim() ||
    process.env.CLIENT_ID?.trim() ||
    process.env.GITHUB_OAUTH_CLIENT_ID?.trim();
  if (direct) return direct;

  // Fallback when OAuth Client ID & non-PEM Client Secret were saved in GITHUB_APP_ID / GITHUB_APP_PRIVATE_KEY
  const appId = process.env.GITHUB_APP_ID?.trim();
  const appSecret = process.env.GITHUB_APP_PRIVATE_KEY?.trim();
  if (appId && appSecret && !appSecret.includes('BEGIN')) {
    return appId;
  }
  return undefined;
}

function getGitHubClientSecret(): string | undefined {
  const direct =
    process.env.GITHUB_CLIENT_SECRET?.trim() ||
    process.env.CLIENT_SECRET?.trim() ||
    process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim();
  if (direct) return direct;

  // Fallback when a non-PEM OAuth Client Secret was saved in GITHUB_APP_PRIVATE_KEY
  const appSecret = process.env.GITHUB_APP_PRIVATE_KEY?.trim();
  if (appSecret && !appSecret.includes('BEGIN')) {
    return appSecret;
  }
  return undefined;
}

export function isGitHubOAuthConfigured(): boolean {
  return Boolean(getGitHubClientId() && getGitHubClientSecret());
}

export function getGitHubCallbackUrl(): string {
  const baseUrl = (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
    ? process.env.APP_URL
    : 'http://localhost:3000'
  ).replace(/\/+$/, '');
  return `${baseUrl}/auth/github/callback`;
}

export function createOAuthState(redirectUri: string): string {
  return createOAuthStateWithPoll(redirectUri).state;
}

export function createOAuthStateWithPoll(redirectUri: string): { state: string; pollToken: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (now - entry.createdAt > STATE_TTL_MS) {
      pendingStates.delete(key);
    }
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(24).toString('hex');
  const pollToken = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    createdAt: now,
    redirectUri,
    pollTokenHash: sha256Hex(pollToken),
  });
  return { state, pollToken };
}

export function consumeOAuthState(state: string): PendingOAuthState | null {
  const entry = pendingStates.get(state);
  if (!entry) return null;
  pendingStates.delete(state);
  if (Date.now() - entry.createdAt > STATE_TTL_MS) {
    return null;
  }
  return entry;
}

function pruneCompletedPolls(now: number): void {
  for (const [key, entry] of completedOAuthPolls.entries()) {
    if (entry.expiresAt <= now) {
      completedOAuthPolls.delete(key);
    }
  }
  while (completedOAuthPolls.size >= MAX_POLL_ENTRIES) {
    const oldestKey = completedOAuthPolls.keys().next().value;
    if (!oldestKey) break;
    completedOAuthPolls.delete(oldestKey);
  }
}

export function recordCompletedOAuthPollSuccess(
  pollTokenHash: string | undefined,
  sessionId: string,
  user: GitHubUserProfile,
): void {
  if (!pollTokenHash) return;
  const now = Date.now();
  pruneCompletedPolls(now);
  completedOAuthPolls.set(pollTokenHash, {
    status: 'completed',
    sessionId,
    user,
    expiresAt: now + POLL_TTL_MS,
  });
}

export function recordCompletedOAuthPollError(
  pollTokenHash: string | undefined,
  error: string,
): void {
  if (!pollTokenHash) return;
  const now = Date.now();
  pruneCompletedPolls(now);
  completedOAuthPolls.set(pollTokenHash, {
    status: 'error',
    error,
    expiresAt: now + POLL_TTL_MS,
  });
}

export function consumeCompletedOAuthPoll(pollToken: string): CompletedOAuthPollEntry | null {
  const clean = pollToken.trim();
  if (clean.length < 32) return null;
  const key = sha256Hex(clean);
  const entry = completedOAuthPolls.get(key);
  if (!entry) return null;
  completedOAuthPolls.delete(key); // Single-use handoff
  if (entry.expiresAt <= Date.now()) {
    return null;
  }
  return entry;
}

export function isOAuthRequestHttps(req: {
  secure?: boolean;
  headers?: Record<string, string | string[] | undefined>;
}): boolean {
  if (req.secure) return true;
  const xfProto = req.headers?.['x-forwarded-proto'];
  if (typeof xfProto === 'string' && xfProto.toLowerCase().includes('https')) return true;
  return getGitHubCallbackUrl().startsWith('https://');
}

export function buildGitHubSessionCookieHeader(params: {
  sessionId: string;
  isHttps: boolean;
  maxAgeSec?: number;
}): string {
  const maxAge = params.maxAgeSec ?? 43200;
  const encoded = encodeURIComponent(params.sessionId);
  if (params.isHttps) {
    // Unpartitioned cookie is required so the top-level OAuth popup and embedded preview iframe share the session.
    return `gh_session=${encoded}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=${maxAge}`;
  }
  return `gh_session=${encoded}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export function buildGitHubAuthorizeUrl(): {
  url: string;
  state: string;
  callbackUrl: string;
  pollToken: string;
} {
  const clientId = getGitHubClientId();
  if (!clientId) {
    throw new Error('GITHUB_CLIENT_ID is not configured on the server.');
  }
  const callbackUrl = getGitHubCallbackUrl();
  const { state, pollToken } = createOAuthStateWithPoll(callbackUrl);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl,
    scope: 'repo read:user',
    state,
  });
  return {
    url: `https://github.com/login/oauth/authorize?${params.toString()}`,
    state,
    callbackUrl,
    pollToken,
  };
}

export function createGitHubSession(accessToken: string, user: GitHubUserProfile): string {
  const now = Date.now();
  for (const [id, sess] of githubSessions.entries()) {
    if (now - sess.createdAt > SESSION_TTL_MS) {
      githubSessions.delete(id);
    }
  }
  while (githubSessions.size >= MAX_GITHUB_SESSIONS) {
    const oldestId = githubSessions.keys().next().value;
    if (oldestId === undefined) break;
    githubSessions.delete(oldestId);
  }
  const sessionId = crypto.randomBytes(32).toString('hex');
  githubSessions.set(sessionId, { accessToken, user, createdAt: now });
  return sessionId;
}

export function getGitHubSession(sessionId: string | undefined): StoredGitHubSession | null {
  if (!sessionId) return null;
  const sess = githubSessions.get(sessionId);
  if (!sess) return null;
  if (Date.now() - sess.createdAt > SESSION_TTL_MS) {
    githubSessions.delete(sessionId);
    return null;
  }
  // Refresh LRU recency on active session access
  githubSessions.delete(sessionId);
  githubSessions.set(sessionId, sess);
  return sess;
}

export function deleteGitHubSession(sessionId: string | undefined): void {
  if (sessionId) {
    githubSessions.delete(sessionId);
  }
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return undefined;
}

function githubApiHeaders(accessToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'TechPlatform-AI-Code-Reviewer',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

const lastRateLimitSyncByScope = new Map<string, number>();

/**
 * Fetches real-time GitHub REST core quota from `GET https://api.github.com/rate_limit`
 * (costs 0 primary GitHub quota). Cached per auth scope for 15s unless `force=true`.
 */
export async function syncGitHubRateLimit(
  accessToken?: string,
  force = false,
): Promise<{ synced: boolean; authenticated: boolean }> {
  const scopeKey = accessToken
    ? crypto.createHash('sha256').update(accessToken).digest('hex').slice(0, 12)
    : 'anonymous';
  const now = Date.now();
  const lastSync = lastRateLimitSyncByScope.get(scopeKey) ?? 0;
  if (!force && now - lastSync < 15_000) {
    return { synced: true, authenticated: Boolean(accessToken) };
  }
  try {
    const res = await globalThis.fetch('https://api.github.com/rate_limit', {
      headers: githubApiHeaders(accessToken),
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) {
      return { synced: false, authenticated: Boolean(accessToken) };
    }
    const json = (await res.json()) as {
      resources?: {
        core?: { limit: number; remaining: number; used: number; reset: number };
      };
    };
    const core = json?.resources?.core;
    if (core && typeof core.limit === 'number' && typeof core.remaining === 'number') {
      githubQuotaGovernor.syncRateLimitCore(
        {
          limit: core.limit,
          remaining: core.remaining,
          used: typeof core.used === 'number' ? core.used : Math.max(0, core.limit - core.remaining),
          reset: typeof core.reset === 'number' ? core.reset : Math.floor(Date.now() / 1000) + 3600,
        },
        accessToken,
      );
      if (lastRateLimitSyncByScope.has(scopeKey)) {
        lastRateLimitSyncByScope.delete(scopeKey);
      }
      lastRateLimitSyncByScope.set(scopeKey, now);
      if (lastRateLimitSyncByScope.size > MAX_RATE_LIMIT_SYNC_SCOPES) {
        const oldestScope = lastRateLimitSyncByScope.keys().next().value;
        if (oldestScope !== undefined) {
          lastRateLimitSyncByScope.delete(oldestScope);
        }
      }
      return { synced: true, authenticated: Boolean(accessToken) };
    }
    return { synced: false, authenticated: Boolean(accessToken) };
  } catch {
    return { synced: false, authenticated: Boolean(accessToken) };
  }
}

export async function exchangeGitHubCode(
  code: string,
  redirectUri: string,
): Promise<{ accessToken: string; user: GitHubUserProfile }> {
  const clientId = getGitHubClientId();
  const clientSecret = getGitHubClientSecret();
  if (!clientId || !clientSecret) {
    throw new Error('GitHub OAuth credentials are not configured on the server.');
  }

  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!tokenRes.ok) {
    throw new Error(`GitHub token exchange failed (${tokenRes.status}).`);
  }

  const tokenJson = await parseGitHubJson<{
    access_token?: string;
    error?: string;
    error_description?: string;
  }>(tokenRes, 'GitHub OAuth token exchange');

  if (!tokenJson.access_token) {
    throw new Error(tokenJson.error_description || tokenJson.error || 'GitHub did not return an access token.');
  }

  const userRes = await fetch('https://api.github.com/user', {
    headers: githubApiHeaders(tokenJson.access_token),
  });
  if (!userRes.ok) {
    throw new Error(`Failed to fetch GitHub user profile (${userRes.status}).`);
  }

  const userJson = await parseGitHubJson<{
    login: string;
    name: string | null;
    avatar_url: string;
    html_url: string;
  }>(userRes, 'GitHub user profile');

  return {
    accessToken: tokenJson.access_token,
    user: {
      login: userJson.login,
      name: userJson.name,
      avatarUrl: userJson.avatar_url,
      htmlUrl: userJson.html_url,
    },
  };
}

export async function fetchUserGitHubRepos(accessToken: string): Promise<GitHubRepoSummary[]> {
  const res = await fetch(
    'https://api.github.com/user/repos?sort=updated&per_page=50&affiliation=owner,collaborator,organization_member',
    { headers: githubApiHeaders(accessToken) },
  );
  if (!res.ok) {
    throw new Error(`GitHub repositories request failed (${res.status}).`);
  }
  const raw = await parseGitHubJson<Array<{
    id: number;
    name: string;
    full_name: string;
    owner: { login: string };
    private: boolean;
    default_branch: string;
    language: string | null;
    html_url: string;
    updated_at: string;
    open_issues_count: number;
  }>>(res, 'GitHub repositories');

  return raw.map((r) => ({
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    owner: r.owner.login,
    private: r.private,
    defaultBranch: r.default_branch || 'main',
    language: r.language || 'Unknown',
    htmlUrl: r.html_url,
    updatedAt: r.updated_at,
    openIssuesCount: r.open_issues_count ?? 0,
  }));
}

export async function fetchGitHubReposByUsername(
  username: string,
  accessToken?: string,
): Promise<GitHubRepoSummary[]> {
  const cleanUser = username.trim().replace(/^@/, '');
  if (!isValidGitHubSlug(cleanUser)) {
    throw new Error('Enter a valid GitHub username or organization name.');
  }

  const res = await fetch(
    `https://api.github.com/users/${encodeURIComponent(cleanUser)}/repos?sort=updated&per_page=30`,
    { headers: githubApiHeaders(accessToken) },
  );
  if (res.status === 404) {
    throw new Error(`GitHub user or organization "${cleanUser}" was not found.`);
  }
  if (!res.ok) {
    throw new Error(`GitHub API returned status ${res.status} while loading repositories for "${cleanUser}".`);
  }
  const raw = await parseGitHubJson<Array<{
    id: number;
    name: string;
    full_name: string;
    owner: { login: string };
    private: boolean;
    default_branch: string;
    language: string | null;
    html_url: string;
    updated_at: string;
    open_issues_count: number;
  }>>(res, `GitHub user repositories (${cleanUser})`);

  return raw.map((r) => ({
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    owner: r.owner.login,
    private: r.private,
    defaultBranch: r.default_branch || 'main',
    language: r.language || 'Code',
    htmlUrl: r.html_url,
    updatedAt: r.updated_at,
    openIssuesCount: r.open_issues_count ?? 0,
  }));
}

export async function fetchGitHubRepoMetadata(
  owner: string,
  repo: string,
  accessToken?: string,
): Promise<GitHubRepoSummary> {
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new Error('Invalid GitHub repository owner or name.');
  }
  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    { headers: githubApiHeaders(accessToken) },
  );
  if (res.status === 404) {
    throw new Error(
      accessToken
        ? `Repository "${owner}/${repo}" was not found or your GitHub account lacks access.`
        : `Repository "${owner}/${repo}" was not found or is private. Connect your GitHub account to analyze private repositories.`,
    );
  }
  if (!res.ok) {
    throw new Error(`GitHub repository lookup failed (${res.status}).`);
  }
  const r = await parseGitHubJson<{
    id: number;
    name: string;
    full_name: string;
    owner: { login: string };
    private: boolean;
    default_branch: string;
    language: string | null;
    html_url: string;
    updated_at: string;
    open_issues_count: number;
  }>(res, `GitHub repository ${owner}/${repo}`);
  return {
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    owner: r.owner.login,
    private: r.private,
    defaultBranch: r.default_branch || 'main',
    language: r.language || 'Code',
    htmlUrl: r.html_url,
    updatedAt: r.updated_at,
    openIssuesCount: r.open_issues_count ?? 0,
  };
}

export async function fetchGitHubRepoPulls(
  owner: string,
  repo: string,
  accessToken?: string,
): Promise<GitHubPrSummary[]> {
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new Error('Invalid GitHub repository owner or name.');
  }
  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls?state=open&per_page=20`,
    { headers: githubApiHeaders(accessToken) },
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch pull requests for ${owner}/${repo} (${res.status}).`);
  }
  const raw = await parseGitHubJson<Array<{
    number: number;
    title: string;
    state: string;
    draft?: boolean;
    user?: { login: string };
    head?: { ref: string; sha?: string };
    base?: { ref: string };
    html_url: string;
    updated_at: string;
  }>>(res, `GitHub pull requests (${owner}/${repo})`);

  return raw.map((pr) => ({
    number: pr.number,
    title: pr.title,
    state: pr.state,
    draft: Boolean(pr.draft),
    author: pr.user?.login || 'unknown',
    sourceBranch: pr.head?.ref || 'feature',
    targetBranch: pr.base?.ref || 'main',
    headSha: pr.head?.sha,
    htmlUrl: pr.html_url,
    updatedAt: pr.updated_at,
  }));
}

const ANALYZABLE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.go',
  '.java',
  '.rb',
  '.php',
  '.cs',
  '.sql',
];

function isCodeFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  if (
    lower.includes('node_modules/') ||
    lower.includes('dist/') ||
    lower.includes('build/') ||
    lower.endsWith('.min.js') ||
    lower.endsWith('package-lock.json') ||
    lower.endsWith('.lock')
  ) {
    return false;
  }
  return ANALYZABLE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

const REPO_CONFIG_CANDIDATES = [
  'package.json',
  'tsconfig.json',
  '.eslintrc.json',
  '.eslintrc.cjs',
  'eslint.config.js',
  'pyproject.toml',
  'ruff.toml',
];

async function fetchSingleGitHubFileContent(
  owner: string,
  repo: string,
  filePath: string,
  ref: string,
  accessToken?: string,
  maxChars: number = 6000,
): Promise<string | null> {
  try {
    const encodedPath = filePath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const res = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`,
      { headers: githubApiHeaders(accessToken) },
    );
    if (!res.ok) return null;
    const json = await parseGitHubJson<{ content?: string; encoding?: string }>(
      res,
      `GitHub file ${filePath}`,
    );
    if (!json.content || json.encoding !== 'base64') return null;
    return Buffer.from(json.content.replace(/\n/g, ''), 'base64').toString('utf8').slice(0, maxChars);
  } catch {
    return null;
  }
}

async function fetchRepoContextBundle(params: {
  owner: string;
  repo: string;
  ref: string;
  changedPaths: string[];
  accessToken?: string;
}): Promise<{
  surroundingFiles: Array<{ path: string; content: string }>;
  repoConfigs: Array<{ path: string; content: string }>;
  packageJsonRaw: string | null;
  ciSignals: Array<{
    name: string;
    status: string;
    conclusion: string | null;
    summary?: string;
    annotations?: Array<{
      path: string;
      startLine: number;
      level: string;
      message: string;
    }>;
  }>;
}> {
  const { owner, repo, ref, changedPaths, accessToken } = params;

  // Fetch up to 3 surrounding full files + up to 4 common repo config files + CI check runs in parallel
  const filesToFetch = changedPaths.filter((p) => isCodeFile(p)).slice(0, 3);
  const configTargets = REPO_CONFIG_CANDIDATES.slice(0, 5);

  const [surroundingResults, configResults, checksResult] = await Promise.all([
    Promise.all(
      filesToFetch.map(async (p) => {
        const content = await fetchSingleGitHubFileContent(owner, repo, p, ref, accessToken, 5500);
        return content ? { path: p, content } : null;
      }),
    ),
    Promise.all(
      configTargets.map(async (cfgPath) => {
        const content = await fetchSingleGitHubFileContent(owner, repo, cfgPath, ref, accessToken, 3500);
        return content ? { path: cfgPath, content } : null;
      }),
    ),
    fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(ref)}/check-runs?per_page=10`,
      { headers: githubApiHeaders(accessToken) },
    )
      .then(async (r) => {
        if (!r.ok) return [];
        const data = await parseGitHubJson<{
          check_runs?: Array<{
            id?: number;
            name: string;
            status: string;
            conclusion: string | null;
            output?: { title?: string | null; summary?: string | null };
          }>;
        }>(r, 'GitHub check-runs');

        const rawRuns = (data.check_runs || []).slice(0, 10);
        // Fetch concrete file:line failure annotations for up to 3 failing check runs
        const failedRuns = rawRuns
          .filter(
            (c) =>
              typeof c.id === 'number' &&
              (c.conclusion === 'failure' || c.conclusion === 'timed_out' || c.conclusion === 'action_required'),
          )
          .slice(0, 3);

        const annotationsByRunId = new Map<
          number,
          Array<{ path: string; startLine: number; level: string; message: string }>
        >();

        if (failedRuns.length > 0) {
          await Promise.all(
            failedRuns.map(async (run) => {
              if (typeof run.id !== 'number') return;
              try {
                const annRes = await fetch(
                  `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/check-runs/${run.id}/annotations?per_page=5`,
                  { headers: githubApiHeaders(accessToken) },
                );
                if (!annRes.ok) return;
                const anns = await parseGitHubJson<
                  Array<{
                    path?: string;
                    start_line?: number;
                    annotation_level?: string;
                    message?: string;
                  }>
                >(annRes, 'GitHub check-run annotations');
                if (Array.isArray(anns) && anns.length > 0) {
                  annotationsByRunId.set(
                    run.id,
                    anns.slice(0, 4).map((a) => ({
                      path: (a.path || 'unknown').slice(0, 200),
                      startLine: Number(a.start_line || 1),
                      level: String(a.annotation_level || 'failure'),
                      message: String(a.message || '').replace(/\s+/g, ' ').trim().slice(0, 220),
                    })),
                  );
                }
              } catch {
                // Annotations are best-effort; never fail context bundle
              }
            }),
          );
        }

        return rawRuns.map((c) => {
          const summaryText = [c.output?.title, c.output?.summary]
            .filter(Boolean)
            .join(' — ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 240);
          return {
            name: c.name,
            status: c.status,
            conclusion: c.conclusion,
            ...(summaryText ? { summary: summaryText } : {}),
            ...(typeof c.id === 'number' && annotationsByRunId.has(c.id)
              ? { annotations: annotationsByRunId.get(c.id) }
              : {}),
          };
        });
      })
      .catch(() => []),
  ]);

  const surroundingFiles = surroundingResults.filter(
    (item): item is { path: string; content: string } => Boolean(item),
  );
  const repoConfigs = configResults.filter(
    (item): item is { path: string; content: string } => Boolean(item),
  );
  const pkgEntry = repoConfigs.find((c) => c.path === 'package.json');

  return {
    surroundingFiles,
    repoConfigs,
    packageJsonRaw: pkgEntry ? pkgEntry.content : null,
    ciSignals: checksResult,
  };
}

export async function fetchGitHubCodeForAnalysis(params: {
  owner: string;
  repo: string;
  prNumber?: number;
  branch?: string;
  accessToken?: string;
}): Promise<GitHubCodeContext> {
  const { owner, repo, prNumber, accessToken } = params;
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new Error('Invalid GitHub owner or repository name.');
  }

  // Mode A: Analyze a specific real Pull Request diff with full-file & repo config context
  if (prNumber && Number.isInteger(prNumber) && prNumber > 0) {
    const [prRes, filesRes, commitsRes] = await Promise.all([
      fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${prNumber}`,
        { headers: githubApiHeaders(accessToken) },
      ),
      fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${prNumber}/files?per_page=15`,
        { headers: githubApiHeaders(accessToken) },
      ),
      fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${prNumber}/commits?per_page=12`,
        { headers: githubApiHeaders(accessToken) },
      ).catch(() => null),
    ]);

    if (!prRes.ok) {
      throw new Error(`Could not load Pull Request #${prNumber} from ${owner}/${repo} (${prRes.status}).`);
    }
    const prData = await parseGitHubJson<{
      number: number;
      title: string;
      html_url: string;
      user?: { login: string };
      head?: { ref: string; sha?: string };
      base?: { ref: string };
    }>(prRes, `GitHub PR #${prNumber}`);

    const rawFiles = filesRes.ok
      ? await parseGitHubJson<Array<{
          filename: string;
          status: string;
          additions: number;
          deletions: number;
          patch?: string;
        }>>(filesRes, `GitHub PR #${prNumber} files`)
      : [];

    const rawCommits =
      commitsRes && commitsRes.ok
        ? await parseGitHubJson<Array<{
            sha: string;
            commit?: { message?: string; author?: { name?: string; date?: string } };
            author?: { login?: string };
          }>>(commitsRes, `GitHub PR #${prNumber} commits`).catch(() => [])
        : [];

    const commits = rawCommits.slice(-10).map((c) => ({
      sha: c.sha.slice(0, 7),
      message: (c.commit?.message || 'Commit').split('\n')[0].slice(0, 140),
      author: c.author?.login || c.commit?.author?.name || prData.user?.login || owner,
      timestamp: c.commit?.author?.date || new Date().toISOString(),
    }));

    const files = [...rawFiles]
      .filter((f) => Boolean(f.patch))
      .sort((a, b) => a.filename.localeCompare(b.filename))
      .slice(0, 8)
      .map((f) => ({
        path: f.filename,
        status: (f.status === 'added' ? 'added' : f.status === 'removed' ? 'deleted' : 'modified') as
          | 'added'
          | 'modified'
          | 'deleted',
        additions: f.additions ?? 0,
        deletions: f.deletions ?? 0,
        patch: (f.patch || '').slice(0, 6000),
      }));

    if (files.length === 0) {
      throw new Error(`Pull Request #${prNumber} has no text diff patches available to analyze.`);
    }

    const headRef = prData.head?.sha || prData.head?.ref || 'HEAD';
    const [contextBundle, repoTreeResult] = await Promise.all([
      fetchRepoContextBundle({
        owner,
        repo,
        ref: headRef,
        changedPaths: files.filter((f) => f.status !== 'deleted').map((f) => f.path),
        accessToken,
      }),
      fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(headRef)}?recursive=1`,
        { headers: githubApiHeaders(accessToken) },
      )
        .then(async (r) => {
          if (!r.ok) return undefined;
          const data = await parseGitHubJson<{
            tree?: Array<{ path: string; type: string; size?: number }>;
          }>(r, `GitHub tree (${owner}/${repo})`);
          return (data.tree || [])
            .filter((item) => item.type === 'blob')
            .slice(0, 300)
            .map((item) => ({ path: item.path, size: item.size }));
        })
        .catch(() => undefined),
    ]);

    const combinedDiff = files
      .map((f) => `--- a/${f.path}\n+++ b/${f.path}\n${f.patch}`)
      .join('\n\n')
      .slice(0, 32_000);

    return {
      targetType: 'pull_request',
      title: prData.title,
      sourceBranch: prData.head?.ref || 'pr-branch',
      targetBranch: prData.base?.ref || 'main',
      prNumber: prData.number,
      githubUrl: prData.html_url,
      authorName: prData.user?.login || owner,
      headSha: prData.head?.sha,
      commits,
      files,
      surroundingFiles: contextBundle.surroundingFiles,
      repoConfigs: contextBundle.repoConfigs,
      repoTree: repoTreeResult,
      packageJsonRaw: contextBundle.packageJsonRaw,
      ciSignals: contextBundle.ciSignals,
      combinedDiff,
      primaryFilePath: files[0].path,
    };
  }

  // Mode B: Analyze real source files from the repository's branch
  const meta = await fetchGitHubRepoMetadata(owner, repo, accessToken);
  const targetBranch = params.branch?.trim() || meta.defaultBranch || 'main';

  const treeRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(targetBranch)}?recursive=1`,
    { headers: githubApiHeaders(accessToken) },
  );
  if (!treeRes.ok) {
    throw new Error(`Could not inspect repository tree on branch "${targetBranch}" (${treeRes.status}).`);
  }

  const treeData = await parseGitHubJson<{
    sha?: string;
    tree?: Array<{ path: string; type: string; size?: number }>;
  }>(treeRes, `GitHub branch tree (${owner}/${repo}@${targetBranch})`);

  // Also inspect the latest commit(s) on targetBranch so recently changed files are ALWAYS prioritized first
  const recentChangedSet = new Set<string>();
  const recentPatchByPath = new Map<string, string>();
  try {
    const commitsRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?sha=${encodeURIComponent(targetBranch)}&per_page=3`,
      { headers: githubApiHeaders(accessToken) },
    );
    if (commitsRes.ok) {
      const recentCommits = await parseGitHubJson<Array<{ sha: string }>>(
        commitsRes,
        `GitHub recent commits (${owner}/${repo}@${targetBranch})`,
      );
      const topCommits = recentCommits.slice(0, 2);
      const commitDetails = await Promise.all(
        topCommits.map(async (c) => {
          const detailRes = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(c.sha)}`,
            { headers: githubApiHeaders(accessToken) },
          );
          if (!detailRes.ok) return null;
          return parseGitHubJson<{
            files?: Array<{ filename: string; status: string; patch?: string }>;
          }>(detailRes, `GitHub commit ${c.sha}`);
        }),
      );
      for (const detail of commitDetails) {
        for (const f of detail?.files || []) {
          if (f.status !== 'removed' && isCodeFile(f.filename)) {
            recentChangedSet.add(f.filename);
            if (f.patch && !recentPatchByPath.has(f.filename)) {
              recentPatchByPath.set(f.filename, f.patch.slice(0, 6000));
            }
          }
        }
      }
    }
  } catch {
    // Non-fatal: fall back to heuristic tree scoring
  }

  const candidates = (treeData.tree || [])
    .filter((item) => item.type === 'blob' && isCodeFile(item.path) && (item.size ?? 0) > 20 && (item.size ?? 0) < 60_000)
    .sort((a, b) => {
      const scorePath = (p: string) => {
        if (recentChangedSet.has(p)) return -1;
        const l = p.toLowerCase();
        if (/(controller|service|route|auth|dao|api|server|index)\b/.test(l)) return 0;
        if (l.startsWith('src/')) return 1;
        if (/(test|spec|mock)/.test(l)) return 3;
        return 2;
      };
      return scorePath(a.path) - scorePath(b.path) || a.path.localeCompare(b.path);
    })
    .slice(0, 10);

  if (candidates.length === 0) {
    throw new Error(`No analyzable source files found in ${owner}/${repo} on branch "${targetBranch}".`);
  }

  const sortedRecentPaths = Array.from(recentChangedSet).sort((a, b) => a.localeCompare(b)).slice(0, 6);

  const [fetchedRaw, contextBundle] = await Promise.all([
    Promise.all(
      candidates.map(async (file) => {
        const recentPatch = recentPatchByPath.get(file.path);
        const decoded = await fetchSingleGitHubFileContent(
          owner,
          repo,
          file.path,
          targetBranch,
          accessToken,
          7500,
        );
        if (!decoded && !recentPatch) return null;
        // Always audit the full source file on repository/branch health scans so bugs outside recent patches are consistently caught
        const content = decoded || recentPatch || '';
        return {
          path: file.path,
          status: 'modified' as const,
          additions: content.split('\n').length,
          deletions: 0,
          patch: content,
        };
      }),
    ),
    fetchRepoContextBundle({
      owner,
      repo,
      ref: targetBranch,
      changedPaths: sortedRecentPaths,
      accessToken,
    }),
  ]);

  const fetchedFiles = fetchedRaw.filter((f): f is NonNullable<typeof f> => Boolean(f));

  if (fetchedFiles.length === 0) {
    throw new Error(`Could not read file contents from ${owner}/${repo}.`);
  }

  const combinedDiff = fetchedFiles
    .map((f) => `// === File: ${f.path} ===\n${f.patch}`)
    .join('\n\n')
    .slice(0, 32_000);

  const repoTree = (treeData.tree || [])
    .filter((item) => item.type === 'blob')
    .slice(0, 300)
    .map((item) => ({ path: item.path, size: item.size }));

  return {
    targetType: 'repo_branch',
    title: `Repository Audit: ${meta.fullName} (${targetBranch})`,
    sourceBranch: targetBranch,
    targetBranch,
    prNumber: 1,
    githubUrl: meta.htmlUrl,
    authorName: owner,
    headSha: treeData.sha,
    files: fetchedFiles,
    surroundingFiles: [],
    repoConfigs: contextBundle.repoConfigs,
    repoTree,
    packageJsonRaw: contextBundle.packageJsonRaw,
    ciSignals: contextBundle.ciSignals,
    combinedDiff,
    primaryFilePath: fetchedFiles[0].path,
  };
}

export interface GitHubBranchSummary {
  name: string;
  sha: string;
  protected: boolean;
}

export interface GitHubCommitSummary {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
  htmlUrl: string;
}

const GIT_REF_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,119}$/;

/**
 * Strictly validates a git branch name, tag, or commit SHA to prevent path traversal or injection.
 */
export function isValidGitRef(ref: string): boolean {
  const trimmed = ref.trim();
  if (!GIT_REF_RE.test(trimmed)) return false;
  if (trimmed.includes('..') || trimmed.includes('//') || trimmed.endsWith('/') || trimmed.endsWith('.lock')) {
    return false;
  }
  return true;
}

export async function fetchGitHubRepoBranches(
  owner: string,
  repo: string,
  accessToken?: string,
): Promise<GitHubBranchSummary[]> {
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new Error('Invalid GitHub repository owner or name.');
  }
  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=30`,
    { headers: githubApiHeaders(accessToken) },
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch branches for ${owner}/${repo} (${res.status}).`);
  }
  const raw = await parseGitHubJson<Array<{
    name: string;
    commit?: { sha: string };
    protected?: boolean;
  }>>(res, `GitHub branches (${owner}/${repo})`);
  return raw.map((b) => ({
    name: b.name,
    sha: b.commit?.sha || '',
    protected: Boolean(b.protected),
  }));
}

export async function fetchGitHubRepoCommits(
  owner: string,
  repo: string,
  branch?: string,
  accessToken?: string,
): Promise<GitHubCommitSummary[]> {
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new Error('Invalid GitHub repository owner or name.');
  }
  const shaParam = branch && isValidGitRef(branch) ? `&sha=${encodeURIComponent(branch)}` : '';
  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?per_page=15${shaParam}`,
    { headers: githubApiHeaders(accessToken) },
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch commits for ${owner}/${repo} (${res.status}).`);
  }
  const raw = await parseGitHubJson<Array<{
    sha: string;
    html_url: string;
    commit: {
      message: string;
      author?: { name?: string; date?: string };
    };
    author?: { login?: string };
  }>>(res, `GitHub commits (${owner}/${repo})`);

  return raw.map((c) => ({
    sha: c.sha,
    shortSha: c.sha.slice(0, 7),
    message: (c.commit?.message || 'Commit').split('\n')[0].slice(0, 140),
    author: c.author?.login || c.commit?.author?.name || owner,
    date: c.commit?.author?.date || new Date().toISOString(),
    htmlUrl: c.html_url,
  }));
}

/**
 * Fetches a real GitHub diff for either a branch/commit comparison (base...head) or a single commit SHA.
 */
export async function fetchGitHubCompareDiff(params: {
  owner: string;
  repo: string;
  base?: string;
  head?: string;
  commitSha?: string;
  accessToken?: string;
}): Promise<GitHubCodeContext> {
  const { owner, repo, accessToken } = params;
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new Error('Invalid GitHub repository owner or name.');
  }

  let title = '';
  let sourceBranch = '';
  let targetBranch = '';
  let githubUrl = `https://github.com/${owner}/${repo}`;
  let authorName = owner;
  let rawFiles: Array<{
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch?: string;
  }> = [];

  if (params.commitSha) {
    const sha = params.commitSha.trim();
    if (!isValidGitRef(sha)) {
      throw new Error('Invalid commit SHA.');
    }
    const res = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(sha)}`,
      { headers: githubApiHeaders(accessToken) },
    );
    if (!res.ok) {
      throw new Error(`Could not load commit ${sha.slice(0, 7)} from ${owner}/${repo} (${res.status}).`);
    }
    const data = await parseGitHubJson<{
      sha: string;
      html_url: string;
      commit?: { message?: string; author?: { name?: string } };
      author?: { login?: string };
      files?: typeof rawFiles;
    }>(res, `GitHub commit ${sha.slice(0, 7)}`);
    const msg = (data.commit?.message || `Commit ${sha.slice(0, 7)}`).split('\n')[0].slice(0, 120);
    title = `Commit ${data.sha.slice(0, 7)}: ${msg}`;
    sourceBranch = data.sha.slice(0, 7);
    targetBranch = `${data.sha.slice(0, 7)}~1`;
    githubUrl = data.html_url || githubUrl;
    authorName = data.author?.login || data.commit?.author?.name || owner;
    rawFiles = data.files || [];
  } else {
    const base = (params.base || '').trim();
    const head = (params.head || '').trim();
    if (!isValidGitRef(base) || !isValidGitRef(head)) {
      throw new Error('Select valid base and head branches or commit refs.');
    }
    const res = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`,
      { headers: githubApiHeaders(accessToken) },
    );
    if (!res.ok) {
      throw new Error(`Could not compare ${base}...${head} in ${owner}/${repo} (${res.status}).`);
    }
    const data = await parseGitHubJson<{
      html_url?: string;
      ahead_by?: number;
      commits?: Array<{ author?: { login?: string }; commit?: { author?: { name?: string } } }>;
      files?: typeof rawFiles;
    }>(res, `GitHub compare ${base}...${head}`);
    title = `Compare Diff: ${base} ... ${head}`;
    sourceBranch = head;
    targetBranch = base;
    githubUrl = data.html_url || githubUrl;
    const latestCommit = data.commits?.[data.commits.length - 1];
    authorName = latestCommit?.author?.login || latestCommit?.commit?.author?.name || owner;
    rawFiles = data.files || [];
  }

  const files = [...rawFiles]
    .filter((f) => Boolean(f.patch))
    .sort((a, b) => a.filename.localeCompare(b.filename))
    .slice(0, 10)
    .map((f) => ({
      path: f.filename,
      status: (f.status === 'added' ? 'added' : f.status === 'removed' ? 'deleted' : 'modified') as
        | 'added'
        | 'modified'
        | 'deleted',
      additions: f.additions ?? 0,
      deletions: f.deletions ?? 0,
      patch: (f.patch || '').slice(0, 6000),
    }));

  if (files.length === 0) {
    throw new Error('No code diff patches found between the selected refs (they may be identical).');
  }

  const combinedDiff = files
    .map((f) => `--- a/${f.path}\n+++ b/${f.path}\n${f.patch}`)
    .join('\n\n')
    .slice(0, 32_000);

  const deterministicCompareNum =
    1000 + (parseInt(crypto.createHash('sha256').update(`${owner}/${repo}:${sourceBranch}:${targetBranch}`).digest('hex').slice(0, 6), 16) % 8999);

  return {
    targetType: 'compare',
    title,
    sourceBranch,
    targetBranch,
    prNumber: deterministicCompareNum,
    githubUrl,
    authorName,
    files,
    combinedDiff,
    primaryFilePath: files[0].path,
  };
}

export function formatGitHubReviewMarkdown(params: {
  qualityScore: number;
  summary: string;
  findings: Array<{
    severity: string;
    category: string;
    title: string;
    filePath: string;
    lineNumber: number;
    description: string;
    suggestedFixAfter?: string;
  }>;
}): string {
  const highOrCrit = params.findings.filter(
    (f) => f.severity === 'critical' || f.severity === 'high',
  ).length;
  const med = params.findings.filter((f) => f.severity === 'medium').length;
  const low = params.findings.filter(
    (f) => f.severity === 'low' || f.severity === 'informational',
  ).length;

  const lines: string[] = [
    `## AI Code Review Summary`,
    ``,
    `**Quality Score:** \`${params.qualityScore}/100\` | **Findings:** ${params.findings.length} (${highOrCrit} critical/high, ${med} medium, ${low} low)`,
    ``,
    params.summary,
  ];

  if (params.findings.length > 0) {
    lines.push('', '### Key Findings', '');
    for (const f of params.findings.slice(0, 12)) {
      lines.push(
        `- **[${f.severity.toUpperCase()}] ${f.title}** (\`${f.filePath}:${f.lineNumber}\` · ${f.category}) — ${f.description}`,
      );
      if (f.suggestedFixAfter) {
        lines.push('  ```', ...f.suggestedFixAfter.split('\n').slice(0, 10).map((l) => `  ${l}`), '  ```');
      }
    }
  } else {
    lines.push('', 'No open findings detected in this review.');
  }

  return lines.join('\n');
}

export async function postGitHubPullRequestReview(_params: {
  owner: string;
  repo: string;
  prNumber: number;
  event: 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES';
  body: string;
  inlineComments?: Array<{ path: string; line: number; body: string }>;
  accessToken: string;
}): Promise<{ reviewId: number; htmlUrl: string; inlinePosted: number }> {
  throw new Error(
    'Read-only policy: this platform only analyzes code and generates suggestions. Posting reviews or approvals to GitHub is disabled.',
  );
}

/**
 * Disabled under strict read-only policy: this app does not publish commit statuses or merge gates to GitHub.
 */
export async function publishGitHubCommitStatus(_params: {
  owner: string;
  repo: string;
  sha: string;
  state: 'success' | 'failure' | 'pending';
  description: string;
  targetUrl?: string;
  accessToken: string;
}): Promise<{ id: number; state: string; context: string; createdAt: string }> {
  throw new Error(
    'Read-only policy: this platform only performs analysis and suggestions. Publishing merge gates or write checks to GitHub is disabled.',
  );
}

/**
 * Fetches the current HEAD SHA of a GitHub PR and compares previousHeadSha...currentHeadSha
 * so incremental re-reviews only analyze newly pushed commits.
 */
export async function fetchGitHubPrIncrementalContext(params: {
  owner: string;
  repo: string;
  prNumber: number;
  previousHeadSha?: string;
  accessToken?: string;
}): Promise<{
  hasNewCommits: boolean;
  currentHeadSha: string;
  previousHeadSha: string | null;
  aheadBy: number;
  codeCtx: GitHubCodeContext | null;
}> {
  const { owner, repo, prNumber, previousHeadSha, accessToken } = params;
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new Error('Invalid GitHub repository owner or name.');
  }

  const prRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${prNumber}`,
    { headers: githubApiHeaders(accessToken) },
  );
  if (!prRes.ok) {
    throw new Error(`Could not load Pull Request #${prNumber} from ${owner}/${repo} (${prRes.status}).`);
  }
  const prData = await parseGitHubJson<{
    number: number;
    title: string;
    html_url: string;
    user?: { login: string };
    head?: { ref: string; sha: string };
    base?: { ref: string };
  }>(prRes, `GitHub PR #${prNumber}`);

  const currentHeadSha = prData.head?.sha || '';
  if (!currentHeadSha) {
    throw new Error(`Pull Request #${prNumber} did not report a head commit SHA.`);
  }

  if (previousHeadSha && previousHeadSha.trim().toLowerCase() === currentHeadSha.toLowerCase()) {
    return {
      hasNewCommits: false,
      currentHeadSha,
      previousHeadSha,
      aheadBy: 0,
      codeCtx: null,
    };
  }

  if (previousHeadSha && isValidGitRef(previousHeadSha)) {
    try {
      const compareCtx = await fetchGitHubCompareDiff({
        owner,
        repo,
        base: previousHeadSha,
        head: currentHeadSha,
        accessToken,
      });
      const bundle = await fetchRepoContextBundle({
        owner,
        repo,
        ref: currentHeadSha,
        changedPaths: compareCtx.files.filter((f) => f.status !== 'deleted').map((f) => f.path),
        accessToken,
      });
      return {
        hasNewCommits: true,
        currentHeadSha,
        previousHeadSha,
        aheadBy: Math.max(1, compareCtx.files.length),
        codeCtx: {
          ...compareCtx,
          title: prData.title,
          prNumber: prData.number,
          sourceBranch: prData.head?.ref || compareCtx.sourceBranch,
          targetBranch: prData.base?.ref || compareCtx.targetBranch,
          githubUrl: prData.html_url,
          authorName: prData.user?.login || compareCtx.authorName,
          headSha: currentHeadSha,
          surroundingFiles: bundle.surroundingFiles,
          repoConfigs: bundle.repoConfigs,
          packageJsonRaw: bundle.packageJsonRaw,
          ciSignals: bundle.ciSignals,
        },
      };
    } catch {
      // If branch was force-pushed and previousHeadSha is no longer an ancestor, fall back to full PR diff
    }
  }

  const fullCtx = await fetchGitHubCodeForAnalysis({
    owner,
    repo,
    prNumber,
    accessToken,
  });
  return {
    hasNewCommits: true,
    currentHeadSha: fullCtx.headSha || currentHeadSha,
    previousHeadSha: previousHeadSha || null,
    aheadBy: Math.max(1, fullCtx.files.length),
    codeCtx: fullCtx,
  };
}

export interface GitHubRepoTreeItem {
  path: string;
  type: 'blob' | 'tree';
  size?: number;
  sha: string;
}

export interface GitHubRepoTreePayload {
  owner: string;
  repo: string;
  ref: string;
  treeSha: string;
  truncated: boolean;
  entries: GitHubRepoTreeItem[];
}

export interface GitHubRepoFilePayload {
  owner: string;
  repo: string;
  ref: string;
  path: string;
  sha: string;
  size: number;
  lineCount: number;
  content: string;
  htmlUrl: string;
  isBinary: boolean;
  isImage: boolean;
  tooLarge: boolean;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|ico|bmp|avif)$/i;
const BINARY_EXT_RE = /\.(pdf|zip|gz|tar|tgz|woff2?|ttf|eot|otf|exe|dll|so|dylib|bin|wasm|class|jar|pyc|mp4|mp3|mov|wav)$/i;
const MAX_EXPLORER_TREE_ENTRIES = 5000;
const MAX_EXPLORER_FILE_BYTES = 512 * 1024; // 512 KB cap for interactive viewer

export function isValidRepoFilePath(rawPath: string): boolean {
  const normalized = rawPath.trim().replace(/^\/+/, '');
  if (!normalized || normalized.length > 512) return false;
  if (normalized.includes('\0') || normalized.includes('\\')) return false;
  const segments = normalized.split('/');
  if (segments.some((s) => !s || s === '.' || s === '..')) return false;
  return true;
}

function encodeGitHubContentPath(filePath: string): string {
  return filePath
    .trim()
    .replace(/^\/+/, '')
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/**
 * Fetches the recursive file/directory tree for a repository at a specific branch, tag, or commit SHA.
 */
export async function fetchGitHubRepoTree(params: {
  owner: string;
  repo: string;
  ref: string;
  accessToken?: string;
}): Promise<GitHubRepoTreePayload> {
  const { owner, repo, accessToken } = params;
  const ref = params.ref.trim();
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new Error('Invalid GitHub repository owner or name.');
  }
  if (!isValidGitRef(ref)) {
    throw new Error('Invalid branch, tag, or commit ref.');
  }

  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
    { headers: githubApiHeaders(accessToken) },
  );

  if (res.status === 409) {
    // Empty repository (Git Repository is empty)
    return {
      owner,
      repo,
      ref,
      treeSha: '',
      truncated: false,
      entries: [],
    };
  }

  if (!res.ok) {
    throw new Error(`Could not load file tree for ${owner}/${repo}@${ref} (${res.status}).`);
  }

  const data = await parseGitHubJson<{
    sha?: string;
    truncated?: boolean;
    tree?: Array<{
      path?: string;
      type?: string;
      size?: number;
      sha?: string;
    }>;
  }>(res, `GitHub tree (${owner}/${repo}@${ref})`);

  const entries: GitHubRepoTreeItem[] = (data.tree || [])
    .filter(
      (item): item is { path: string; type: 'blob' | 'tree'; size?: number; sha?: string } =>
        Boolean(item.path) && (item.type === 'blob' || item.type === 'tree'),
    )
    .slice(0, MAX_EXPLORER_TREE_ENTRIES)
    .map((item) => ({
      path: item.path,
      type: item.type,
      size: typeof item.size === 'number' ? item.size : undefined,
      sha: item.sha || '',
    }));

  return {
    owner,
    repo,
    ref,
    treeSha: data.sha || '',
    truncated: Boolean(data.truncated) || (data.tree?.length || 0) > MAX_EXPLORER_TREE_ENTRIES,
    entries,
  };
}

/**
 * Fetches decoded UTF-8 file contents for a single file on a branch/commit, guarding binary & oversized blobs.
 */
export async function fetchGitHubRepoFile(params: {
  owner: string;
  repo: string;
  path: string;
  ref: string;
  accessToken?: string;
}): Promise<GitHubRepoFilePayload> {
  const { owner, repo, accessToken } = params;
  const ref = params.ref.trim();
  const cleanPath = params.path.trim().replace(/^\/+/, '');
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new Error('Invalid GitHub repository owner or name.');
  }
  if (!isValidGitRef(ref)) {
    throw new Error('Invalid branch, tag, or commit ref.');
  }
  if (!isValidRepoFilePath(cleanPath)) {
    throw new Error('Invalid file path.');
  }

  const encodedPath = encodeGitHubContentPath(cleanPath);
  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`,
    { headers: githubApiHeaders(accessToken) },
  );

  if (!res.ok) {
    throw new Error(`Could not load "${cleanPath}" at ${ref} (${res.status}).`);
  }

  const data = await parseGitHubJson<
    | Array<unknown>
    | {
        type?: string;
        encoding?: string;
        size?: number;
        name?: string;
        path?: string;
        sha?: string;
        content?: string;
        html_url?: string;
      }
  >(res, `GitHub file (${owner}/${repo}:${cleanPath})`);

  if (Array.isArray(data) || data.type !== 'file') {
    throw new Error(`"${cleanPath}" is a directory or submodule, not a viewable source file.`);
  }

  const size = typeof data.size === 'number' ? data.size : 0;
  const htmlUrl =
    data.html_url ||
    `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/blob/${encodeURIComponent(ref)}/${encodedPath}`;
  const isImage = IMAGE_EXT_RE.test(cleanPath);
  const isBinaryExt = BINARY_EXT_RE.test(cleanPath);

  if (size > MAX_EXPLORER_FILE_BYTES) {
    return {
      owner,
      repo,
      ref,
      path: data.path || cleanPath,
      sha: data.sha || '',
      size,
      lineCount: 0,
      content: '',
      htmlUrl,
      isBinary: isImage || isBinaryExt,
      isImage,
      tooLarge: true,
    };
  }

  if (isBinaryExt || (isImage && !cleanPath.toLowerCase().endsWith('.svg'))) {
    return {
      owner,
      repo,
      ref,
      path: data.path || cleanPath,
      sha: data.sha || '',
      size,
      lineCount: 0,
      content: '',
      htmlUrl,
      isBinary: true,
      isImage,
      tooLarge: false,
    };
  }

  let decoded = '';
  if (typeof data.content === 'string') {
    if (data.encoding === 'base64') {
      const buf = Buffer.from(data.content.replace(/\n/g, ''), 'base64');
      // Detect NUL bytes in binary blobs lacking known extensions
      if (buf.subarray(0, Math.min(buf.length, 4096)).includes(0)) {
        return {
          owner,
          repo,
          ref,
          path: data.path || cleanPath,
          sha: data.sha || '',
          size,
          lineCount: 0,
          content: '',
          htmlUrl,
          isBinary: true,
          isImage,
          tooLarge: false,
        };
      }
      decoded = buf.toString('utf8');
    } else {
      decoded = data.content;
    }
  }

  const normalizedContent = decoded.replace(/\r\n/g, '\n');
  const lineCount = normalizedContent.length === 0 ? 0 : normalizedContent.split('\n').length;

  return {
    owner,
    repo,
    ref,
    path: data.path || cleanPath,
    sha: data.sha || '',
    size,
    lineCount,
    content: normalizedContent,
    htmlUrl,
    isBinary: false,
    isImage,
    tooLarge: false,
  };
}



