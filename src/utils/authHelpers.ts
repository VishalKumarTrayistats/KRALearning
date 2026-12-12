export interface AuthIdentitySummary {
  isAuthenticated: boolean;
  displayName: string;
  subtitle: string;
  initials: string;
  authProviders: Array<'google' | 'github'>;
}

export function deriveUserInitials(raw?: string | null): string {
  const cleaned = (raw || '').trim();
  if (!cleaned) return 'U';
  const base = cleaned.includes('@') ? cleaned.split('@')[0] : cleaned;
  const parts = base
    .replace(/[._-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return base.slice(0, 2).toUpperCase();
}

export function resolveAuthIdentity(params: {
  firebaseUser?: { displayName?: string | null; email?: string | null } | null;
  githubUser?: { login: string; name?: string | null } | null;
}): AuthIdentitySummary {
  const providers: Array<'google' | 'github'> = [];
  if (params.firebaseUser) providers.push('google');
  if (params.githubUser) providers.push('github');

  if (providers.length === 0) {
    return {
      isAuthenticated: false,
      displayName: 'Guest',
      subtitle: 'Not signed in',
      initials: 'G',
      authProviders: [],
    };
  }

  const displayName =
    params.firebaseUser?.displayName?.trim() ||
    params.githubUser?.name?.trim() ||
    (params.firebaseUser?.email ? params.firebaseUser.email.split('@')[0] : '') ||
    params.githubUser?.login ||
    'Workspace User';

  const subtitle =
    params.firebaseUser?.email ||
    (params.githubUser?.login ? `@${params.githubUser.login} · GitHub` : 'Signed in');

  return {
    isAuthenticated: true,
    displayName,
    subtitle,
    initials: deriveUserInitials(displayName),
    authProviders: providers,
  };
}

export function formatAuthError(error: unknown, provider: 'google' | 'github'): string {
  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : '';
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';
  const combined = `${rawCode} ${rawMessage}`.toLowerCase();

  if (combined.includes('popup-closed-by-user') || combined.includes('cancelled') || combined.includes('closed')) {
    return provider === 'google'
      ? 'Google sign-in window was closed before completing authentication.'
      : 'GitHub sign-in window was closed before completing authentication.';
  }
  if (combined.includes('popup-blocked')) {
    return 'Your browser blocked the sign-in popup. Please allow popups for this site and try again.';
  }
  if (combined.includes('network-request-failed') || combined.includes('failed to fetch')) {
    return 'Network connection interrupted while signing in. Please check your connection and retry.';
  }
  if (combined.includes('unauthorized-domain')) {
    return 'This preview domain is not authorized for sign-in yet. Check your Firebase Auth authorized domains.';
  }
  if (combined.includes('oauth is not configured') || combined.includes('not configured')) {
    return 'GitHub OAuth is not configured on this server yet. Sign in with Google, then add your GitHub app credentials in Integrations.';
  }
  if (combined.includes('cancelled-popup-request')) {
    return 'A sign-in popup is already open. Complete that window or close it and try again.';
  }

  return provider === 'google'
    ? 'Unable to complete Google sign-in right now. Please try again.'
    : 'Unable to complete GitHub sign-in right now. Please try again.';
}
