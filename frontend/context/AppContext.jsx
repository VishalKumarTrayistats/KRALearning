import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  DEFAULT_BRAIN_RULES,
  DEFAULT_BRAIN_TECHNOLOGIES,
  slugifyBrainTechName,
} from '../shared/brainEngine.js';
import {
  computeContentFingerprint,
  filterApplicableLearnedRules,
  getBranchHealthKey,
  getHealthGrade,
  normalizeCodeSnippetForComparison,
  normalizeRepoKey,
} from '../shared/reviewMemory.js';
import {
  computeNextScheduledRun,
  evaluateMergeGate,
  reconcileIncrementalFindings,
} from '../shared/reviewAccuracy.js';
import {
  buildPrioritizedRoadmap,
  calculateQualityScore,
  SCORE_ALGORITHM_VERSION,
} from '../shared/qualityScoreService.js';
import {
  INITIAL_AUDIT_LOGS,
  INITIAL_FINDINGS,
  INITIAL_INTEGRATIONS,
  INITIAL_NOTIFICATIONS,
  INITIAL_PULL_REQUESTS,
  INITIAL_REPOSITORIES,
  INITIAL_REVIEW_HISTORY,
  INITIAL_SETTINGS,
  INITIAL_TEAM_MEMBERS,
  LEGACY_DEMO_REPO_IDS,
} from '../data/seedData.js';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../services/firebase.js';
import { formatAuthError, resolveAuthIdentity } from '../utils/authHelpers.js';
import { apiEventSource, apiFetch, apiOrigin, apiUrl, safeReadJson } from '../services/http.js';
import { encodeRouteHash, parseRouteHash } from '../utils/uxHelpers.js';
import { useToast } from './ToastContext.jsx';
import {
  LOCAL_BRAIN_RULES_KEY,
  LOCAL_BRAIN_TECHS_KEY,
  LOCAL_BRAIN_TIPS_KEY,
  LOCAL_BRANCH_HEALTH_KEY,
  LOCAL_LEARNED_RULES_KEY,
  LOCAL_PR_CHATS_KEY,
  LOCAL_RECOMMENDATION_DECISIONS_KEY,
  LOCAL_REPO_AUDITS_KEY,
  LOCAL_SCHEDULES_KEY,
  loadLocalJson,
  loadLocalPrefs,
  sanitizeFirestoreId,
  saveLocalJson,
  saveLocalPrefs,
} from './workspaceStorage.js';

function timestampToIso(val) {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val).toDate === 'function') {
    return (val).toDate().toISOString();
  }
  if (typeof val === 'string' && val.length > 0) return val;
  return new Date().toISOString();
}

const ORG_ID = 'techplatform';
const AppContext = createContext(null);

export const AppProvider = ({ children }) => {
  const initialHashRoute = useMemo(
    () => (typeof window !== 'undefined' ? parseRouteHash(window.location.hash) : null),
    [],
  );
  const [activePage, setActivePage] = useState(initialHashRoute?.page ?? 'dashboard');
  const [selectedPrId, setSelectedPrId] = useState(initialHashRoute?.prId ?? '');
  const [prDetailTab, setPrDetailTab] = useState(
    initialHashRoute?.prTab ?? 'ai_review',
  );
  const [selectedDeveloperId, setSelectedDeveloperId] = useState(
    initialHashRoute?.developerId ?? '',
  );
  const [globalSearch, setGlobalSearch] = useState('');
  const applyingHashChangeRef = useRef(false);

  const [firebaseUser, setFirebaseUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSynced, setCloudSynced] = useState(false);
  const [previewRole, setPreviewRole] = useState('Admin');

  const [repositories, setRepositories] = useState(INITIAL_REPOSITORIES);
  const [pullRequests, setPullRequests] = useState(INITIAL_PULL_REQUESTS);
  const [findings, setFindings] = useState(INITIAL_FINDINGS);
  const [reviewHistory, setReviewHistory] = useState(INITIAL_REVIEW_HISTORY);
  const [teamMembers, setTeamMembers] = useState(INITIAL_TEAM_MEMBERS);
  const [integrations, setIntegrations] = useState(INITIAL_INTEGRATIONS);

  const fallbackPrId = pullRequests[0]?.id;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleHashChange = () => {
      const parsed = parseRouteHash(window.location.hash);
      if (!parsed) return;
      applyingHashChangeRef.current = true;
      setActivePage(parsed.page);
      if (parsed.prId) setSelectedPrId(parsed.prId);
      if (parsed.prTab) setPrDetailTab(parsed.prTab);
      else if (parsed.page === 'pr-detail') setPrDetailTab('ai_review');
      if (parsed.developerId) setSelectedDeveloperId(parsed.developerId);
    };
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('popstate', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('popstate', handleHashChange);
    };
  }, []);
  const [settings, setSettings] = useState(() => {
    const prefs = loadLocalPrefs();
    return {
      ...INITIAL_SETTINGS,
      customReviewGuidelines:
        prefs.customReviewGuidelines !== undefined
          ? prefs.customReviewGuidelines
          : INITIAL_SETTINGS.customReviewGuidelines,
      slackWebhookUrl: prefs.slackWebhookUrl ?? INITIAL_SETTINGS.slackWebhookUrl,
      enableTwoPassVerification:
        prefs.enableTwoPassVerification ?? INITIAL_SETTINGS.enableTwoPassVerification ?? true,
      minConfidenceThreshold:
        prefs.minConfidenceThreshold ?? INITIAL_SETTINGS.minConfidenceThreshold ?? 0.65,
      useGitHubCommitSuggestions:
        prefs.useGitHubCommitSuggestions ?? INITIAL_SETTINGS.useGitHubCommitSuggestions ?? true,
    };
  });
  const [auditLogs, setAuditLogs] = useState(INITIAL_AUDIT_LOGS);
  const [notifications, setNotifications] = useState(INITIAL_NOTIFICATIONS);
  const [aiHealth, setAiHealth] = useState(null);
  const [quotaStatus, setQuotaStatus] = useState(null);
  const [workspaceHydrating, setWorkspaceHydrating] = useState(false);
  const [reviewJobs, setReviewJobs] = useState([]);
  const [queueMetrics, setQueueMetrics] = useState({
    queuedCount: 0,
    activeWorkers: 0,
    maxConcurrency: 2,
    maxQueueDepth: 500,
    processedCount: 0,
    supersededCount: 0,
    avgProcessingMs: 1500,
  });
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
  const [syncingGitHubRepos, setSyncingGitHubRepos] = useState(false);
  const [syncingGitHubPulls, setSyncingGitHubPulls] = useState(false);
  const [lastPrSyncAt, setLastPrSyncAt] = useState(null);
  const syncInFlightRef = useRef(false);
  const lastAutoSyncTriggerAtRef = useRef(0);
  const initialAutoSyncedUserRef = useRef(null);
  const [learnedRules, setLearnedRules] = useState(() => {
    const loaded = loadLocalJson(LOCAL_LEARNED_RULES_KEY, []);
    return Array.isArray(loaded) ? loaded : [];
  });
  const [recommendationDecisions, setRecommendationDecisions] = useState(() => {
    const loaded = loadLocalJson(LOCAL_RECOMMENDATION_DECISIONS_KEY, []);
    return Array.isArray(loaded) ? loaded : [];
  });
  const [branchHealthMap, setBranchHealthMap] = useState(() => {
    const loaded = loadLocalJson(LOCAL_BRANCH_HEALTH_KEY, {});
    return loaded && typeof loaded === 'object' ? loaded : {};
  });
  const [repoAudits, setRepoAudits] = useState(() => {
    const loaded = loadLocalJson(LOCAL_REPO_AUDITS_KEY, {});
    return loaded && typeof loaded === 'object' ? loaded : {};
  });
  const [selectedRepoAuditKey, setSelectedRepoAuditKey] = useState(null);
  const [prChats, setPrChats] = useState(() => {
    const loaded = loadLocalJson(LOCAL_PR_CHATS_KEY, {});
    return loaded && typeof loaded === 'object' ? loaded : {};
  });
  const [scheduledScans, setScheduledScans] = useState(() => {
    const loaded = loadLocalJson(LOCAL_SCHEDULES_KEY, []);
    return Array.isArray(loaded) ? loaded : [];
  });
  const [brainTechnologies, setBrainTechnologies] = useState(() => {
    const loaded = loadLocalJson(LOCAL_BRAIN_TECHS_KEY, []);
    if (Array.isArray(loaded) && loaded.length > 0) {
      const existingIds = new Set(loaded.map((t) => t.id));
      const missingCore = DEFAULT_BRAIN_TECHNOLOGIES.filter((t) => !existingIds.has(t.id));
      return [...loaded, ...missingCore];
    }
    return DEFAULT_BRAIN_TECHNOLOGIES;
  });
  const [brainRules, setBrainRules] = useState(() => {
    const loaded = loadLocalJson(LOCAL_BRAIN_RULES_KEY, []);
    return Array.isArray(loaded) && loaded.length > 0 ? loaded : DEFAULT_BRAIN_RULES;
  });
  const [brainTips, setBrainTips] = useState(() => {
    const loaded = loadLocalJson(LOCAL_BRAIN_TIPS_KEY, []);
    return Array.isArray(loaded) ? loaded : [];
  });
  const { pushToast, dismissToast } = useToast();

  useEffect(() => {
    saveLocalJson(LOCAL_LEARNED_RULES_KEY, learnedRules);
  }, [learnedRules]);

  useEffect(() => {
    saveLocalJson(LOCAL_BRAIN_TECHS_KEY, brainTechnologies);
  }, [brainTechnologies]);

  useEffect(() => {
    saveLocalJson(LOCAL_BRAIN_RULES_KEY, brainRules);
  }, [brainRules]);

  useEffect(() => {
    saveLocalJson(LOCAL_BRAIN_TIPS_KEY, brainTips);
  }, [brainTips]);

  useEffect(() => {
    saveLocalJson(LOCAL_RECOMMENDATION_DECISIONS_KEY, recommendationDecisions);
  }, [recommendationDecisions]);

  useEffect(() => {
    saveLocalJson(LOCAL_BRANCH_HEALTH_KEY, branchHealthMap);
  }, [branchHealthMap]);

  useEffect(() => {
    saveLocalJson(LOCAL_REPO_AUDITS_KEY, repoAudits);
  }, [repoAudits]);

  useEffect(() => {
    saveLocalJson(LOCAL_PR_CHATS_KEY, prChats);
  }, [prChats]);

  useEffect(() => {
    saveLocalJson(LOCAL_SCHEDULES_KEY, scheduledScans);
  }, [scheduledScans]);

  useEffect(() => {
    apiFetch('/api/v1/schedules')
      .then((res) => (res.ok ? safeReadJson(res) : null))
      .then((json) => {
        if (json?.ok && Array.isArray(json.data?.schedules) && json.data.schedules.length > 0) {
          setScheduledScans((prev) => {
            const byId = new Map(prev.map((s) => [s.id, s]));
            for (const s of json.data.schedules) {
              byId.set(s.id, s);
            }
            return Array.from(byId.values());
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const initialLocal = loadLocalJson(LOCAL_RECOMMENDATION_DECISIONS_KEY, []);
    const payload = Array.isArray(initialLocal) ? initialLocal.slice(0, 120) : [];
    apiFetch('/api/v1/memory/decisions/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decisions: payload }),
    })
      .then((res) => (res.ok ? safeReadJson(res) : null))
      .then((json) => {
        if (json?.ok && Array.isArray(json.data?.decisions)) {
          const serverDecisions = json.data.decisions;
          if (serverDecisions.length > 0) {
            setRecommendationDecisions(serverDecisions);
          }
        }
      })
      .catch(() => {});
  }, []);

  const recordBranchHealth = useCallback(
    (params) => {
      if (!params.repoFullName || !params.branchName) return;
      const open = params.prFindings.filter((f) => f.status === 'open');
      const criticalCount = open.filter((f) => f.severity === 'critical').length;
      const highCount = open.filter((f) => f.severity === 'high').length;
      const key = getBranchHealthKey(params.repoFullName, params.branchName);
      const snapshot = {
        repoFullName: params.repoFullName,
        branchName: params.branchName,
        qualityScore: params.qualityScore,
        healthGrade: getHealthGrade(params.qualityScore, true),
        openFindingsCount: open.length,
        criticalCount,
        highCount,
        dependencyIssuesCount: params.dependencyIssuesCount,
        lastScannedAt: new Date().toISOString(),
        lastReviewPrId: params.lastReviewPrId,
      };
      setBranchHealthMap((prev) => ({ ...prev, [key]: snapshot }));
    },
    [],
  );

  const getBranchHealth = useCallback(
    (repoFullName, branchName) => {
      const key = getBranchHealthKey(repoFullName, branchName);
      return branchHealthMap[key] ?? null;
    },
    [branchHealthMap],
  );

  const getRepoAudit = useCallback(
    (repoFullName, branchName) => {
      const key = getBranchHealthKey(repoFullName, branchName);
      return repoAudits[key] ?? null;
    },
    [repoAudits],
  );

  const openRepoAudit = useCallback((auditKey) => {
    setSelectedRepoAuditKey(auditKey);
  }, []);

  const closeRepoAudit = useCallback(() => {
    setSelectedRepoAuditKey(null);
  }, []);

  const getApplicableRulesPayload = useCallback(
    (repoFullName) =>
      filterApplicableLearnedRules(learnedRules, repoFullName).map((r) => ({
        title: r.title,
        instruction: r.instruction,
        scope: r.scope,
        repoFullName: r.repoFullName,
        category: r.category,
      })),
    [learnedRules],
  );

  const getBrainPayload = useCallback(() => {
    return {
      technologies: brainTechnologies.slice(0, 40),
      rules: brainRules.slice(0, 160),
    };
  }, [brainTechnologies, brainRules]);

  const ingestScanBrainInsights = useCallback(
    (insights) => {
      if (!insights) return;

      const appliedIds = new Set(insights.appliedRules.map((r) => r.ruleId));
      if (appliedIds.size > 0) {
        const now = new Date().toISOString();
        setBrainRules((prev) =>
          prev.map((r) =>
            appliedIds.has(r.id)
              ? { ...r, timesApplied: (r.timesApplied || 0) + 1, updatedAt: now }
              : r,
          ),
        );
      }

      if (!Array.isArray(insights.enhancementTips) || insights.enhancementTips.length === 0) {
        return;
      }

      setBrainTips((prev) => {
        const existingKeys = new Set(
          prev.map((t) => `${t.technologyId}::${t.title.trim().toLowerCase()}`),
        );
        const freshTips = [];
        for (const tip of insights.enhancementTips) {
          const key = `${tip.technologyId}::${tip.title.trim().toLowerCase()}`;
          if (!existingKeys.has(key)) {
            existingKeys.add(key);
            freshTips.push(tip);
          }
        }
        if (freshTips.length === 0) return prev;

        if (firebaseUser && cloudSynced) {
          for (const tip of freshTips) {
            const safeTipId = sanitizeFirestoreId(tip.id);
            void setDoc(doc(db, `orgs/${ORG_ID}/brainTips`, safeTipId), {
              technologyId: sanitizeFirestoreId(tip.technologyId),
              technologyName: tip.technologyName.slice(0, 80) || 'JavaScript',
              title: tip.title.slice(0, 160) || 'Brain Tip',
              rationale: tip.rationale.slice(0, 1200) || 'Detected during repository scan.',
              suggestedInstruction: tip.suggestedInstruction.slice(0, 2000) || tip.title.slice(0, 160),
              priority: tip.priority,
              targetLayers: tip.targetLayers.slice(0, 15).map((s) => s.slice(0, 40)),
              filePattern: (tip.filePattern || '').slice(0, 240),
              badExample: (tip.badExample || '').slice(0, 2000),
              goodExample: (tip.goodExample || '').slice(0, 2000),
              sourceScanLabel: tip.sourceScanLabel.slice(0, 200) || 'Repository Scan',
              evidenceFiles: tip.sourceRepo ? [tip.sourceRepo.slice(0, 240)] : [],
              status: 'pending',
              ownerId: firebaseUser.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch((err) => {
              try {
                handleFirestoreError(err, OperationType.WRITE, `orgs/${ORG_ID}/brainTips/${safeTipId}`);
              } catch {
                // Local state still keeps the tip
              }
            });
          }
        }

        return [...freshTips, ...prev].slice(0, 100);
      });
    },
    [firebaseUser, cloudSynced],
  );

  const getApplicableDecisionsPayload = useCallback(
    (repoFullName) => {
      const targetKey = repoFullName ? normalizeRepoKey(repoFullName) : '';
      return recommendationDecisions
        .filter((d) => !targetKey || normalizeRepoKey(d.repoFullName) === targetKey)
        .sort((a, b) => {
          const priority = (s) =>
            s === 'applied_by_dev' ? 3 : s === 'rejected_false_positive' ? 2 : 1;
          if (priority(a.status) !== priority(b.status)) {
            return priority(b.status) - priority(a.status);
          }
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        })
        .slice(0, 60)
        .map((d) => ({
          id: String(d.id).slice(0, 120),
          repoFullName: String(d.repoFullName).slice(0, 200),
          filePath: String(d.filePath || 'unknown').slice(0, 300),
          title: String(d.title).slice(0, 200),
          category: String(d.category).slice(0, 40),
          decisionSummary: String(d.decisionSummary || d.title).slice(0, 400),
          beforeSnippet: d.beforeSnippet ? String(d.beforeSnippet).slice(0, 800) : undefined,
          recommendedSnippet: d.recommendedSnippet ? String(d.recommendedSnippet).slice(0, 800) : undefined,
          beforeFingerprint: d.beforeFingerprint ? String(d.beforeFingerprint).slice(0, 120) : undefined,
          afterFingerprint: d.afterFingerprint ? String(d.afterFingerprint).slice(0, 120) : undefined,
          status: d.status,
          sourceModel: d.sourceModel ? String(d.sourceModel).slice(0, 120) : undefined,
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
        }));
    },
    [recommendationDecisions],
  );

  const mergeIncomingDecisions = useCallback((incoming) => {
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    setRecommendationDecisions((prev) => {
      const byId = new Map(prev.map((d) => [d.id, d]));
      for (const d of incoming) {
        const existing = byId.get(d.id);
        if (!existing || new Date(d.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()) {
          byId.set(d.id, d);
        }
      }
      return Array.from(byId.values())
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, 200);
    });
  }, []);

  const syncDecisionFromFindingAction = useCallback(
    (target, nextDecisionStatus) => {
      const targetPr = pullRequests.find((p) => p.id === target.prId);
      const repoFullName = targetPr?.repoFullName || target.repoName || 'workspace/repo';
      const targetRepoKey = normalizeRepoKey(repoFullName);
      const nowIso = new Date().toISOString();
      const normAfter = normalizeCodeSnippetForComparison(target.suggestedFixAfter || '');
      const normBefore = normalizeCodeSnippetForComparison(target.suggestedFixBefore || '');
      const afterFingerprint = normAfter ? computeContentFingerprint(normAfter) : undefined;
      const beforeFingerprint = normBefore ? computeContentFingerprint(normBefore) : undefined;

      const matchExisting = recommendationDecisions.find(
        (d) =>
          normalizeRepoKey(d.repoFullName) === targetRepoKey &&
          (d.filePath === target.filePath ||
            d.filePath.endsWith(target.filePath) ||
            target.filePath.endsWith(d.filePath)) &&
          ((afterFingerprint && d.afterFingerprint === afterFingerprint) ||
            d.title.trim().toLowerCase() === target.title.trim().toLowerCase()),
      );

      const summaryText = (target.description || target.whyItMatters || target.title)
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, 280);
      const recordToSync = matchExisting
        ? {
            ...matchExisting,
            status: nextDecisionStatus,
            updatedAt: nowIso,
          }
        : {
            id: `dec-${computeContentFingerprint(`${targetRepoKey}::${target.filePath}::${target.title}::${afterFingerprint || summaryText}`).slice(6, 18)}`,
            repoFullName,
            filePath: target.filePath,
            title: target.title.slice(0, 140),
            category: target.category,
            decisionSummary: summaryText,
            beforeSnippet: target.suggestedFixBefore ? target.suggestedFixBefore.slice(0, 600) : undefined,
            recommendedSnippet: target.suggestedFixAfter ? target.suggestedFixAfter.slice(0, 600) : undefined,
            beforeFingerprint,
            afterFingerprint,
            status: nextDecisionStatus,
            sourceModel: target.source === 'gemini' ? settings.defaultModel : 'static_analysis',
            createdAt: nowIso,
            updatedAt: nowIso,
          };

      setRecommendationDecisions((prev) => {
        const nextList = prev.filter((d) => d.id !== recordToSync.id);
        return [recordToSync, ...nextList].slice(0, 200);
      });

      apiFetch('/api/v1/memory/decisions/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoFullName, decisions: [recordToSync] }),
      }).catch(() => {});
    },
    [pullRequests, recommendationDecisions, settings.defaultModel],
  );

  const navigate = useCallback((page, prId) => {
    if (prId) setSelectedPrId(prId);
    setActivePage(page);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const selectPrAndNavigate = useCallback(
    (prId) => {
      navigate('pr-detail', prId);
    },
    [navigate],
  );

  const openDeveloperProfile = useCallback((idOrName) => {
    if (idOrName) {
      setSelectedDeveloperId(idOrName);
    }
    setActivePage('developers');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const currentRole = useMemo(() => {
    if (firebaseUser) {
      if (firebaseUser.email === 'iamvishalumar30@gmail.com') return 'Admin';
      const found = teamMembers.find((m) => m.email === firebaseUser.email);
      return found?.role ?? 'Developer';
    }
    return previewRole;
  }, [firebaseUser, teamMembers, previewRole]);

  const currentUserName = useMemo(() => {
    if (firebaseUser?.displayName) return firebaseUser.displayName;
    if (firebaseUser?.email) return firebaseUser.email.split('@')[0];
    return 'Vishal Kumar';
  }, [firebaseUser]);

  const currentUserInitials = useMemo(() => {
    const parts = currentUserName.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return currentUserName.slice(0, 2).toUpperCase();
  }, [currentUserName]);

  const appendAuditLog = useCallback(
    (action, targetType, targetId, details) => {
      const entry = {
        id: `aud-${Date.now()}`,
        actorName: currentUserName,
        actorRole: currentRole,
        action,
        targetType,
        targetId,
        details,
        createdAt: new Date().toISOString(),
      };
      setAuditLogs((prev) => [entry, ...prev]);

      if (firebaseUser && cloudSynced) {
        const logPath = `orgs/${ORG_ID}/auditLogs`;
        setDoc(doc(db, logPath, entry.id), {
          actorUid: firebaseUser.uid,
          actorName: currentUserName.slice(0, 120),
          action: action.slice(0, 120),
          targetType: targetType.slice(0, 60),
          targetId: targetId.slice(0, 128),
          details: details.slice(0, 1000),
          createdAt: serverTimestamp(),
        }).catch((err) => {
          console.error('Audit log Firestore write skipped:', err);
        });
      }
    },
    [currentUserName, currentRole, firebaseUser, cloudSynced],
  );

  const [githubSessionToken, setGithubSessionToken] = useState(null);
  const [githubStatusReady, setGithubStatusReady] = useState(false);
  const [githubStatus, setGithubStatus] = useState({
    oauthConfigured: false,
    connected: false,
    user: null,
    callbackUrl:
      typeof window !== 'undefined'
        ? apiUrl('/auth/github/callback').startsWith('http')
          ? apiUrl('/auth/github/callback')
          : `${window.location.origin}${apiUrl('/auth/github/callback')}`
        : '/auth/github/callback',
  });
  const activeOAuthFlowRef = useRef({
    popup: null,
    pollToken: null,
    intervalId: null,
    timeoutId: null,
    cleanupListeners: null,
    completed: false,
    pollInFlight: false,
  });

  const authIdentity = useMemo(
    () =>
      resolveAuthIdentity({
        firebaseUser,
        githubUser: githubStatus.connected ? githubStatus.user : null,
      }),
    [firebaseUser, githubStatus.connected, githubStatus.user],
  );

  // Keep URL hash synchronized with active view/PR/developer once authenticated
  // (preserves incoming deep-linked hashes across login and keeps "/" clean on the login page)
  useEffect(() => {
    if (typeof window === 'undefined' || !authIdentity.isAuthenticated) return;
    if (applyingHashChangeRef.current) {
      applyingHashChangeRef.current = false;
      return;
    }
    const nextHash = encodeRouteHash({
      page: activePage,
      prId: activePage === 'pr-detail' ? selectedPrId || fallbackPrId : undefined,
      developerId: activePage === 'developers' ? selectedDeveloperId || undefined : undefined,
      prTab: activePage === 'pr-detail' ? prDetailTab : undefined,
    });
    if (window.location.hash !== nextHash) {
      if (!window.location.hash) {
        window.history.replaceState(null, '', nextHash);
      } else {
        window.history.pushState(null, '', nextHash);
      }
    }
  }, [
    authIdentity.isAuthenticated,
    activePage,
    selectedPrId,
    fallbackPrId,
    selectedDeveloperId,
    prDetailTab,
  ]);

  const buildGitHubHeaders = useCallback(
    (extra) => {
      const headers = {
        'X-Requested-With': 'XMLHttpRequest',
        ...extra,
      };
      if (githubSessionToken) {
        headers.Authorization = `Bearer ${githubSessionToken}`;
      }
      return headers;
    },
    [githubSessionToken],
  );

  const refreshGitHubStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/github/status', {
        headers: buildGitHubHeaders(),
        credentials: 'include',
      });
      if (!res.ok) return;
      const json = await safeReadJson(res);
      if (json?.ok && json.data) {
        setGithubStatus(json.data);
      }
    } catch {
      // Offline
    } finally {
      setGithubStatusReady(true);
    }
  }, [buildGitHubHeaders]);

  const refreshQueueSnapshot = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/jobs?limit=16', {
        headers: buildGitHubHeaders(),
        credentials: 'include',
      });
      if (!res.ok) return;
      const json = await safeReadJson(res);
      if (json?.ok && json.data) {
        if (json.data.metrics) {
          setQueueMetrics(json.data.metrics);
        }
        if (Array.isArray(json.data.jobs)) {
          setReviewJobs((prev) => {
            const prMap = new Map(prev.map((j) => [j.id, j.resultPrId]));
            return (json.data.jobs).map((serverJob) => ({
              ...serverJob,
              resultPrId: serverJob.resultPrId || prMap.get(serverJob.id),
            }));
          });
        }
      }
    } catch {
      // Non-fatal
    }
  }, [buildGitHubHeaders]);

  const cancelQueuedJob = useCallback(
    async (jobId) => {
      try {
        const res = await apiFetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`, {
          method: 'DELETE',
          credentials: 'include',
        });
        const json = await safeReadJson(res);
        if (res.ok && json.ok) {
          setReviewJobs((prev) =>
            prev.map((j) =>
              j.id === jobId
                ? {
                    ...j,
                    status: 'cancelled',
                    stage: 'cancelled',
                    stageMessage: 'Cancelled before execution',
                    completedAt: new Date().toISOString(),
                  }
                : j,
            ),
          );
          pushToast({
            type: 'info',
            title: 'Queued Review Cancelled',
            description: 'Removed pending PR review job from the queue.',
          });
          void refreshQueueSnapshot();
        } else {
          pushToast({
            type: 'warning',
            title: 'Cannot Cancel Job',
            description: json.error || 'Job is already running or completed.',
          });
        }
      } catch {
        pushToast({ type: 'error', title: 'Queue Error', description: 'Unable to cancel job.' });
      }
    },
    [pushToast, refreshQueueSnapshot],
  );

  const upsertQueueJob = useCallback((job) => {
    setReviewJobs((prev) => {
      const existing = prev.find((j) => j.id === job.id);
      const merged = {
        ...(existing || {}),
        ...job,
        resultPrId: job.resultPrId || existing?.resultPrId,
      };
      const rest = prev.filter((j) => j.id !== job.id);
      const all = [merged, ...rest];
      return all.slice(0, 24);
    });
  }, []);

  const waitForQueuedJob = useCallback(
    async (jobId) => {
      return new Promise((resolve, reject) => {
        let settled = false;
        let es = null;
        let pollTimer = null;

        const cleanup = () => {
          if (es) {
            es.close();
            es = null;
          }
          if (pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
          }
        };

        const finish = (jobPayload) => {
          if (settled) return;
          settled = true;
          cleanup();
          upsertQueueJob(jobPayload);
          void refreshQueueSnapshot();
          resolve(jobPayload);
        };

        const fail = (err) => {
          if (settled) return;
          settled = true;
          cleanup();
          void refreshQueueSnapshot();
          reject(err);
        };

        const isTerminal = (status) =>
          status === 'completed' ||
          status === 'failed' ||
          status === 'superseded' ||
          status === 'cancelled';

        const pollOnce = async () => {
          try {
            const res = await apiFetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`, {
              credentials: 'include',
            });
            const json = await safeReadJson(res);
            if (!res.ok || !json.ok || !json.data) {
              fail(new Error(json.error || 'Queued review job disappeared'));
              return;
            }
            const jobData = json.data;
            upsertQueueJob(jobData);
            if (isTerminal(jobData.status)) {
              finish(jobData);
            }
          } catch {
            // Keep polling transiently
          }
        };

        if (typeof EventSource !== 'undefined') {
          try {
            es = apiEventSource(`/api/v1/jobs/${encodeURIComponent(jobId)}/stream`);
            es.addEventListener('job', (evt) => {
              try {
                const parsed = JSON.parse((evt).data);
                upsertQueueJob(parsed);
                if (isTerminal(parsed.status)) {
                  finish(parsed);
                }
              } catch {
                // Ignore malformed frame
              }
            });
            es.onerror = () => {
              if (es) {
                es.close();
                es = null;
              }
              if (!settled) {
                if (pollTimer !== null) {
                  window.clearInterval(pollTimer);
                }
                void pollOnce();
                pollTimer = window.setInterval(() => void pollOnce(), 900);
              }
            };
            // Safety fallback poller every 4s in case proxies buffer SSE
            pollTimer = window.setInterval(() => void pollOnce(), 4000);
            return;
          } catch {
            // Fall back to direct polling
          }
        }

        void pollOnce();
        pollTimer = window.setInterval(() => void pollOnce(), 900);
      });
    },
    [refreshQueueSnapshot, upsertQueueJob],
  );

  const hasActiveQueueJobs = useMemo(
    () => reviewJobs.some((j) => j.status === 'queued' || j.status === 'processing'),
    [reviewJobs],
  );

  useEffect(() => {
    if (!hasActiveQueueJobs) return;
    const timer = window.setInterval(() => {
      void refreshQueueSnapshot();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [hasActiveQueueJobs, refreshQueueSnapshot]);

  const refreshAiHealth = useCallback(
    async (forceSync = false) => {
      try {
        const res = await apiFetch(`/api/v1/admin/ai/health${forceSync ? '?sync=true' : ''}`, {
          headers: buildGitHubHeaders(),
          credentials: 'include',
        });
        if (!res.ok) return;
        const json = await safeReadJson(res);
        if (json?.ok && json.data?.health) {
          setAiHealth(json.data.health);
        }
        if (json?.ok && json.data?.githubQuota && json.data?.geminiPacer && json.data?.queueMetrics) {
          setQueueMetrics(json.data.queueMetrics);
          setQuotaStatus({
            githubAuthenticated: Boolean(json.data.githubAuthenticated),
            githubQuota: json.data.githubQuota,
            geminiPacer: json.data.geminiPacer,
            queueMetrics: json.data.queueMetrics,
          });
        }
      } catch {
        // Backend unreachable or offline
      }
    },
    [buildGitHubHeaders],
  );

  useEffect(() => {
    void refreshAiHealth(true);
    void refreshGitHubStatus();
    void refreshQueueSnapshot();
  }, [refreshAiHealth, refreshGitHubStatus, refreshQueueSnapshot]);

  // Keep real-time GitHub /rate_limit & live Gemini usage synced when GitHub auth changes or every 30s
  useEffect(() => {
    void refreshAiHealth(true);
    const interval = window.setInterval(() => {
      void refreshAiHealth(false);
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [githubStatus.connected, refreshAiHealth]);

  const clearActiveOAuthFlow = useCallback(() => {
    const flow = activeOAuthFlowRef.current;
    if (flow.intervalId !== null) {
      window.clearInterval(flow.intervalId);
      flow.intervalId = null;
    }
    if (flow.timeoutId !== null) {
      window.clearTimeout(flow.timeoutId);
      flow.timeoutId = null;
    }
    if (flow.cleanupListeners) {
      flow.cleanupListeners();
      flow.cleanupListeners = null;
    }
    flow.popup = null;
    flow.pollToken = null;
    flow.pollInFlight = false;
  }, []);

  const applyGitHubOAuthSuccess = useCallback(
    (payload) => {
      const flow = activeOAuthFlowRef.current;
      if (flow.completed && payload.user?.login) {
        return;
      }
      flow.completed = true;
      const popupToClose = flow.popup;
      clearActiveOAuthFlow();

      if (typeof payload.sessionToken === 'string' && payload.sessionToken.length >= 16) {
        setGithubSessionToken(payload.sessionToken);
      }
      if (payload.user) {
        setGithubStatus((prev) => ({
          ...prev,
          connected: true,
          user: payload.user ?? null,
        }));
        pushToast({
          type: 'success',
          title: `Connected GitHub (@${payload.user.login})`,
          description: 'You can now browse your repositories and run live AI reviews.',
        });
      }
      if (popupToClose && !popupToClose.closed) {
        try {
          popupToClose.close();
        } catch {
          // Ignore cross-origin close restrictions
        }
      }
      try {
        window.focus();
      } catch {
        // Ignore iframe focus restrictions
      }
    },
    [clearActiveOAuthFlow, pushToast],
  );

  const applyGitHubOAuthError = useCallback(
    (errorText) => {
      const flow = activeOAuthFlowRef.current;
      if (flow.completed) return;
      flow.completed = true;
      const popupToClose = flow.popup;
      clearActiveOAuthFlow();
      if (popupToClose && !popupToClose.closed) {
        try {
          popupToClose.close();
        } catch {
          // Ignore
        }
      }
      pushToast({
        type: 'error',
        title: 'GitHub Connection Error',
        description: errorText || 'Authorization was cancelled or failed.',
      });
    },
    [clearActiveOAuthFlow, pushToast],
  );

  useEffect(() => {
    const handlePayload = (data) => {
      if (!data || typeof data !== 'object') return;
      const msg = data;
      if (msg.type === 'GITHUB_OAUTH_SUCCESS') {
        applyGitHubOAuthSuccess({
          user: msg.user ?? undefined,
          sessionToken: typeof msg.sessionToken === 'string' ? msg.sessionToken : null,
        });
      } else if (msg.type === 'GITHUB_OAUTH_ERROR') {
        applyGitHubOAuthError(String(msg.error || 'Authorization was cancelled or failed.'));
      }
    };

    const handleOAuthMessage = (event) => {
      const allowedApiOrigin = apiOrigin();
      if (event.origin !== window.location.origin && (!allowedApiOrigin || event.origin !== allowedApiOrigin)) {
        return;
      }
      handlePayload(event.data);
    };
    window.addEventListener('message', handleOAuthMessage);

    let channel = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel('trayistats_github_oauth');
        channel.onmessage = (evt) => handlePayload(evt.data);
      } catch {
        channel = null;
      }
    }

    return () => {
      window.removeEventListener('message', handleOAuthMessage);
      if (channel) {
        channel.close();
      }
      clearActiveOAuthFlow();
    };
  }, [applyGitHubOAuthError, applyGitHubOAuthSuccess, clearActiveOAuthFlow]);

  // Synchronize authenticated Firebase user with Firestore org workspace
  const syncWorkspaceWithFirestore = useCallback(
    async (user) => {
      setWorkspaceHydrating(true);
      try {
        const userRef = doc(db, 'users', user.uid);
        const userSnap = await getDoc(userRef);
        const isBootAdmin = user.email === 'iamvishalumar30@gmail.com';
        if (!userSnap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            displayName: (user.displayName || user.email?.split('@')[0] || 'Engineer').slice(0, 120),
            email: (user.email || 'user@techplatform.io').slice(0, 200),
            role: isBootAdmin ? 'Admin' : 'Developer',
            status: 'active',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const orgRef = doc(db, 'orgs', ORG_ID);
        const orgSnap = await getDoc(orgRef);
        if (!orgSnap.exists() && isBootAdmin) {
          await setDoc(orgRef, {
            name: INITIAL_SETTINGS.organizationName,
            plan: INITIAL_SETTINGS.plan,
            defaultLanguage: INITIAL_SETTINGS.defaultLanguage,
            qualityScoreThreshold: INITIAL_SETTINGS.qualityScoreThreshold,
            autoReview: INITIAL_SETTINGS.autoReview,
            inlineComments: INITIAL_SETTINGS.inlineComments,
            includeSuggestions: INITIAL_SETTINGS.includeSuggestions,
            failOnHighSeverity: INITIAL_SETTINGS.failOnHighSeverity,
            defaultModel: INITIAL_SETTINGS.defaultModel,
            thinkingLevel: INITIAL_SETTINGS.thinkingLevel,
            timeoutMs: INITIAL_SETTINGS.timeoutMs,
            maxRetries: INITIAL_SETTINGS.maxRetries,
            ownerId: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (orgSnap.exists()) {
          const data = orgSnap.data();
          setSettings((prev) => ({
            ...prev,
            organizationName: String(data.name || prev.organizationName),
            defaultLanguage: String(data.defaultLanguage || prev.defaultLanguage),
            qualityScoreThreshold: Number(data.qualityScoreThreshold ?? prev.qualityScoreThreshold),
            autoReview: Boolean(data.autoReview ?? prev.autoReview),
            inlineComments: Boolean(data.inlineComments ?? prev.inlineComments),
            includeSuggestions: Boolean(data.includeSuggestions ?? prev.includeSuggestions),
            failOnHighSeverity: Boolean(data.failOnHighSeverity ?? prev.failOnHighSeverity),
            defaultModel: String(data.defaultModel || prev.defaultModel),
            thinkingLevel: (data.thinkingLevel) || prev.thinkingLevel,
            timeoutMs: Number(data.timeoutMs ?? prev.timeoutMs),
            maxRetries: Number(data.maxRetries ?? prev.maxRetries),
          }));
        }

        // Load persisted real user repositories, pull requests, findings, and review history
        const reposQ = query(collection(db, `orgs/${ORG_ID}/repositories`), limit(50));
        const reposSnap = await getDocs(reposQ);
        const repoMap = new Map();
        if (!reposSnap.empty) {
          const loadedRepos = reposSnap.docs
            .filter((d) => !LEGACY_DEMO_REPO_IDS.has(d.id))
            .map((d) => {
              const v = d.data();
              const repo = {
                id: d.id,
                name: String(v.name),
                fullName: String(v.fullName),
                defaultBranch: String(v.defaultBranch),
                language: String(v.language),
                prCount: Number(v.prCount ?? 0),
                findingCount: Number(v.findingCount ?? 0),
                qualityScore: Number(v.qualityScore ?? 100),
                autoReview: Boolean(v.autoReview),
                status: (v.status) || 'connected',
                lastReviewAt: timestampToIso(v.updatedAt),
                rulesProfile: 'strict',
              };
              repoMap.set(repo.id, repo);
              return repo;
            });
          if (loadedRepos.length > 0) {
            setRepositories((prev) => {
              const byKey = new Map(prev.map((r) => [r.fullName.toLowerCase(), r]));
              for (const r of loadedRepos) {
                if (!byKey.has(r.fullName.toLowerCase())) {
                  byKey.set(r.fullName.toLowerCase(), r);
                }
              }
              return Array.from(byKey.values());
            });
          }
        }

        const prsQ = query(collection(db, `orgs/${ORG_ID}/pullRequests`), limit(40));
        const prsSnap = await getDocs(prsQ);
        if (!prsSnap.empty) {
          const loadedPrs = prsSnap.docs
            .filter((d) => !LEGACY_DEMO_REPO_IDS.has(String(d.data().repoId || '')))
            .map((d) => {
              const v = d.data();
              const repoId = String(v.repoId);
              const matchedRepo = repoMap.get(repoId);
              const repoFullName = matchedRepo?.fullName || String(v.repoName);
              const authorName = String(v.authorName || 'Engineer');
              return {
                id: d.id,
                prNumber: Number(v.prNumber || 1),
                title: String(v.title || 'Pull Request'),
                repoId,
                repoName: String(v.repoName || 'repo'),
                repoFullName,
                authorName,
                authorInitials: authorName.slice(0, 2).toUpperCase(),
                sourceBranch: String(v.sourceBranch || 'main'),
                targetBranch: String(v.targetBranch || 'main'),
                filesChanged: Number(v.filesChanged ?? 0),
                additions: Number(v.additions ?? 0),
                deletions: Number(v.deletions ?? 0),
                commitsCount: Number(v.commitsCount ?? 1),
                qualityScore: Number(v.qualityScore ?? 0),
                reviewStatus: (v.reviewStatus) || 'ai_reviewed',
                outcome: (v.outcome) || 'open',
                reviewDurationSec: Number(v.reviewDurationSec ?? 1),
                summary: String(v.summary || ''),
                createdAt: timestampToIso(v.createdAt),
                updatedAt: timestampToIso(v.updatedAt),
                githubUrl: repoFullName.includes('/')
                  ? `https://github.com/${repoFullName}/pull/${Number(v.prNumber || 1)}`
                  : '',
                files: [],
                commits: [],
                checks: [],
              };
            })
            .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

          if (loadedPrs.length > 0) {
            setPullRequests((prev) => {
              const byId = new Map(prev.map((p) => [p.id, p]));
              for (const pr of loadedPrs) {
                if (!byId.has(pr.id)) byId.set(pr.id, pr);
              }
              return Array.from(byId.values()).sort(
                (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
              );
            });
          }
        }

        const findingsQ = query(collection(db, `orgs/${ORG_ID}/findings`), limit(120));
        const findingsSnap = await getDocs(findingsQ);
        if (!findingsSnap.empty) {
          const loadedFindings = findingsSnap.docs
            .filter((d) => !LEGACY_DEMO_REPO_IDS.has(String(d.data().repoId || '')))
            .map((d) => {
              const v = d.data();
              return {
                id: d.id,
                prId: String(v.prId),
                prNumber: Number(v.prNumber || 1),
                repoId: String(v.repoId),
                repoName: String(v.repoName),
                severity: (v.severity) || 'medium',
                category: (v.category) || 'maintainability',
                title: String(v.title),
                description: String(v.description),
                whyItMatters: String(v.whyItMatters || ''),
                filePath: String(v.filePath),
                lineNumber: Number(v.lineNumber || 1),
                source: (v.source) || 'static_analysis',
                confidence: Number(v.confidence ?? 0.8),
                status: (v.status) || 'open',
                suggestedFixBefore: typeof v.suggestedFixBefore === 'string' ? v.suggestedFixBefore : undefined,
                suggestedFixAfter: typeof v.suggestedFixAfter === 'string' ? v.suggestedFixAfter : undefined,
                codeComparison:
                  v.codeComparison && typeof v.codeComparison === 'object'
                    ? {
                        oldCodeBenefits: Array.isArray((v.codeComparison).oldCodeBenefits)
                          ? ((v.codeComparison).oldCodeBenefits).map(String)
                          : [],
                        oldCodeDemerits: Array.isArray((v.codeComparison).oldCodeDemerits)
                          ? ((v.codeComparison).oldCodeDemerits).map(String)
                          : [],
                        newCodeBenefits: Array.isArray((v.codeComparison).newCodeBenefits)
                          ? ((v.codeComparison).newCodeBenefits).map(String)
                          : [],
                        newCodeDemerits: Array.isArray((v.codeComparison).newCodeDemerits)
                          ? ((v.codeComparison).newCodeDemerits).map(String)
                          : [],
                        oldCodeScenario:
                          typeof (v.codeComparison).oldCodeScenario === 'string'
                            ? String((v.codeComparison).oldCodeScenario)
                            : undefined,
                        newCodeScenario:
                          typeof (v.codeComparison).newCodeScenario === 'string'
                            ? String((v.codeComparison).newCodeScenario)
                            : undefined,
                      }
                    : undefined,
                isActionable: true,
                detectedAt: timestampToIso(v.createdAt),
              };
            });

          if (loadedFindings.length > 0) {
            setFindings((prev) => {
              const byId = new Map(prev.map((f) => [f.id, f]));
              for (const f of loadedFindings) {
                if (!byId.has(f.id)) byId.set(f.id, f);
              }
              return Array.from(byId.values());
            });
          }
        }

        const historyQ = query(collection(db, `orgs/${ORG_ID}/reviewHistory`), limit(60));
        const historySnap = await getDocs(historyQ);
        if (!historySnap.empty) {
          const loadedHistory = historySnap.docs
            .filter((d) => !LEGACY_DEMO_REPO_IDS.has(String(d.data().repoId || '')))
            .map((d) => {
              const v = d.data();
              const score = Number(v.qualityScore ?? 0);
              return {
                id: d.id,
                prId: String(v.prId),
                prNumber: Number(v.prNumber || 1),
                prTitle: String(v.prTitle),
                repoId: String(v.repoId),
                repoName: String(v.repoName),
                qualityScore: score,
                outcome: (v.outcome) || 'open',
                reviewDurationSec: Number(v.reviewDurationSec ?? 1),
                reviewerName: String(v.reviewerName || 'Gemini'),
                issuesFound: Number(v.issuesFound ?? 0),
                improved: score >= 80,
                scoreAlgorithmVersion: String(v.scoreAlgorithmVersion || SCORE_ALGORITHM_VERSION),
                reviewedAt: timestampToIso(v.createdAt),
              };
            })
            .sort((a, b) => new Date(b.reviewedAt).getTime() - new Date(a.reviewedAt).getTime());

          if (loadedHistory.length > 0) {
            setReviewHistory((prev) => {
              const byId = new Map(prev.map((h) => [h.id, h]));
              for (const h of loadedHistory) {
                if (!byId.has(h.id)) byId.set(h.id, h);
              }
              return Array.from(byId.values()).sort(
                (a, b) => new Date(b.reviewedAt).getTime() - new Date(a.reviewedAt).getTime(),
              );
            });
          }
        }

        const [brainTechSnap, brainRuleSnap, brainTipSnap] = await Promise.all([
          getDocs(query(collection(db, `orgs/${ORG_ID}/brainTechnologies`), limit(50))),
          getDocs(query(collection(db, `orgs/${ORG_ID}/brainRules`), limit(150))),
          getDocs(query(collection(db, `orgs/${ORG_ID}/brainTips`), limit(100))),
        ]);

        if (!brainTechSnap.empty) {
          const loadedTechs = brainTechSnap.docs.map((d) => {
            const v = d.data();
            return {
              id: d.id,
              slug: String(v.slug || d.id),
              name: String(v.name || 'Custom Stack'),
              description: String(v.description || ''),
              isBuiltIn: Boolean(v.isCore ?? v.isBuiltIn),
              filePatterns: Array.isArray(v.filePatterns) ? v.filePatterns.map(String) : [],
              detectionKeywords: Array.isArray(v.detectionKeywords) ? v.detectionKeywords.map(String) : [],
              enabled: v.enabled !== false,
              createdAt: timestampToIso(v.createdAt),
              updatedAt: timestampToIso(v.updatedAt),
            };
          });
          setBrainTechnologies((prev) => {
            const byId = new Map(prev.map((t) => [t.id, t]));
            for (const t of loadedTechs) byId.set(t.id, t);
            return Array.from(byId.values());
          });
        }

        if (!brainRuleSnap.empty) {
          const loadedRules = brainRuleSnap.docs.map((d) => {
            const v = d.data();
            return {
              id: d.id,
              technologyId: String(v.technologyId || 'tech-javascript'),
              title: String(v.title || 'Rule'),
              instruction: String(v.instruction || ''),
              priority: (v.priority) || 'high',
              targetLayers: Array.isArray(v.targetLayers) ? v.targetLayers.map(String) : [],
              filePattern: String(v.filePattern || ''),
              badExample: String(v.badExample || ''),
              goodExample: String(v.goodExample || ''),
              enabled: v.enabled !== false,
              source: (v.source) || 'manual',
              timesApplied: Number(v.timesApplied ?? 0),
              createdAt: timestampToIso(v.createdAt),
              updatedAt: timestampToIso(v.updatedAt),
            };
          });
          setBrainRules((prev) => {
            const byId = new Map(prev.map((r) => [r.id, r]));
            for (const r of loadedRules) byId.set(r.id, r);
            return Array.from(byId.values());
          });
        }

        if (!brainTipSnap.empty) {
          const loadedTips = brainTipSnap.docs.map((d) => {
            const v = d.data();
            const evidenceArr = Array.isArray(v.evidenceFiles) ? v.evidenceFiles.map(String) : [];
            return {
              id: d.id,
              technologyId: String(v.technologyId || 'tech-javascript'),
              technologyName: String(v.technologyName || 'JavaScript'),
              title: String(v.title || 'Enhancement Tip'),
              rationale: String(v.rationale || ''),
              suggestedInstruction: String(v.suggestedInstruction || ''),
              priority: (v.priority) || 'high',
              targetLayers: Array.isArray(v.targetLayers) ? v.targetLayers.map(String) : [],
              filePattern: String(v.filePattern || ''),
              badExample: String(v.badExample || ''),
              goodExample: String(v.goodExample || ''),
              sourceRepo: String(v.sourceRepo || evidenceArr[0] || 'Repository'),
              sourceScanLabel: String(v.sourceScanLabel || 'Repository Scan'),
              status: (v.status) || 'pending',
              createdAt: timestampToIso(v.createdAt),
            };
          });
          setBrainTips((prev) => {
            const byId = new Map(prev.map((t) => [t.id, t]));
            for (const t of loadedTips) byId.set(t.id, t);
            return Array.from(byId.values()).sort(
              (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
            );
          });
        }

        setCloudSynced(true);
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.GET, `orgs/${ORG_ID}`);
        } catch {
          setCloudSynced(false);
        }
      } finally {
        setWorkspaceHydrating(false);
      }
    },
    [],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        void syncWorkspaceWithFirestore(user);
      } else {
        setCloudSynced(false);
      }
    });
    return unsub;
  }, [syncWorkspaceWithFirestore]);

  const signInWithGoogle = useCallback(
    async (options) => {
      try {
        await signInWithPopup(auth, googleProvider);
        pushToast({
          type: 'success',
          title: 'Signed in with Google',
          description: 'Cloud persistence and role-based access control are now active.',
        });
        return { ok: true };
      } catch (err) {
        const friendlyMessage = formatAuthError(err, 'google');
        if (!options?.suppressErrorToast) {
          pushToast({
            type: 'error',
            title: 'Google sign-in failed',
            description: friendlyMessage,
          });
        }
        return { ok: false, error: friendlyMessage };
      }
    },
    [pushToast],
  );

  const signOut = useCallback(async () => {
    try {
      if (auth.currentUser) {
        await firebaseSignOut(auth);
      }
    } catch {
      // Continue clearing session
    }
    if (githubStatus.connected || githubSessionToken) {
      try {
        await apiFetch('/api/v1/github/disconnect', {
          method: 'POST',
          headers: buildGitHubHeaders(),
          credentials: 'include',
        });
      } catch {
        // Ignore network errors on sign-out
      }
      setGithubSessionToken(null);
      setGithubStatus((prev) => ({ ...prev, connected: false, user: null }));
    }
    setCloudSynced(false);
    setActivePage('dashboard');
    pushToast({ type: 'info', title: 'Signed out', description: 'You have been signed out safely.' });
  }, [buildGitHubHeaders, githubSessionToken, githubStatus.connected, pushToast]);

  const persistReviewToFirestore = useCallback(
    async (
      pr,
      newFindings,
      historyEntry,
      repoMeta,
    ) => {
      if (!firebaseUser || !cloudSynced) return;
      const safeRepoId = sanitizeFirestoreId(pr.repoId);
      const safePrId = sanitizeFirestoreId(pr.id);
      try {
        if (repoMeta) {
          const repoRef = doc(db, `orgs/${ORG_ID}/repositories`, safeRepoId);
          const repoSnap = await getDoc(repoRef);
          if (!repoSnap.exists()) {
            await setDoc(repoRef, {
              name: repoMeta.name.slice(0, 120) || 'repo',
              fullName: repoMeta.fullName.slice(0, 200) || repoMeta.name.slice(0, 120),
              defaultBranch: repoMeta.defaultBranch.slice(0, 80) || 'main',
              language: repoMeta.language.slice(0, 60) || 'Code',
              prCount: Math.max(0, Math.min(100000, repoMeta.prCount)),
              findingCount: Math.max(0, Math.min(100000, repoMeta.findingCount)),
              qualityScore: Math.max(0, Math.min(100, Math.round(repoMeta.qualityScore))),
              autoReview: Boolean(repoMeta.autoReview),
              status: repoMeta.status,
              ownerId: firebaseUser.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          } else {
            await updateDoc(repoRef, {
              prCount: Math.max(0, Math.min(100000, repoMeta.prCount)),
              findingCount: Math.max(0, Math.min(100000, repoMeta.findingCount)),
              qualityScore: Math.max(0, Math.min(100, Math.round(repoMeta.qualityScore))),
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        }

        const prRef = doc(db, `orgs/${ORG_ID}/pullRequests`, safePrId);
        const prSnap = await getDoc(prRef);
        const clampedScore = Math.max(0, Math.min(100, Math.round(pr.qualityScore)));
        const clampedDuration = Math.max(0, Math.min(36000, Math.round(pr.reviewDurationSec)));
        if (!prSnap.exists()) {
          await setDoc(prRef, {
            prNumber: Math.max(1, Math.min(1000000, Math.round(pr.prNumber || 1))),
            title: (pr.title || 'Pull Request').slice(0, 240),
            repoId: safeRepoId,
            repoName: (pr.repoName || 'repo').slice(0, 120),
            authorName: (pr.authorName || currentUserName).slice(0, 120),
            sourceBranch: (pr.sourceBranch || 'feature').slice(0, 120),
            targetBranch: (pr.targetBranch || 'main').slice(0, 120),
            filesChanged: Math.max(0, Math.min(10000, pr.filesChanged)),
            additions: Math.max(0, Math.min(1000000, pr.additions)),
            deletions: Math.max(0, Math.min(1000000, pr.deletions)),
            commitsCount: Math.max(0, Math.min(10000, pr.commitsCount)),
            qualityScore: clampedScore,
            reviewStatus: pr.reviewStatus,
            outcome: pr.outcome,
            reviewDurationSec: clampedDuration,
            summary: (pr.summary || '').slice(0, 2000),
            ownerId: firebaseUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(prRef, {
            outcome: pr.outcome,
            reviewStatus: pr.reviewStatus,
            qualityScore: clampedScore,
            summary: (pr.summary || '').slice(0, 2000),
            reviewDurationSec: clampedDuration,
            updatedAt: serverTimestamp(),
          });
        }

        const allowedCategories = new Set([
          'security',
          'performance',
          'correctness',
          'maintainability',
          'code_style',
          'testing',
          'architecture',
        ]);
        for (const f of newFindings.slice(0, 25)) {
          const safeFindingId = sanitizeFirestoreId(f.id);
          const firestoreCategory = allowedCategories.has(f.category)
            ? f.category
            : f.category === 'scalability'
              ? 'performance'
              : f.category === 'reliability'
                ? 'correctness'
                : 'maintainability';
          const firestoreSource = f.source === 'gemini' ? 'gemini' : 'static_analysis';
          const payload = {
            prId: safePrId,
            prNumber: Math.max(1, Math.min(1000000, Math.round(f.prNumber || pr.prNumber || 1))),
            repoId: safeRepoId,
            repoName: (f.repoName || pr.repoName || 'repo').slice(0, 120),
            severity: f.severity,
            category: firestoreCategory,
            title: (f.title || 'Code Finding').slice(0, 240),
            description: (f.description || 'Finding detected').slice(0, 2000),
            filePath: (f.filePath || 'src/index.ts').slice(0, 300),
            lineNumber: Math.max(1, Math.min(1000000, Math.round(f.lineNumber || 1))),
            source: firestoreSource,
            confidence: Math.max(0, Math.min(1, Number(f.confidence ?? 0.8))),
            status: f.status,
            ownerId: firebaseUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (f.whyItMatters) payload.whyItMatters = f.whyItMatters.slice(0, 1000);
          if (f.suggestedFixBefore) payload.suggestedFixBefore = f.suggestedFixBefore.slice(0, 2000);
          if (f.suggestedFixAfter) payload.suggestedFixAfter = f.suggestedFixAfter.slice(0, 2000);
          await setDoc(doc(db, `orgs/${ORG_ID}/findings`, safeFindingId), payload).catch(() => {});
        }

        const safeHistoryId = sanitizeFirestoreId(historyEntry.id);
        await setDoc(doc(db, `orgs/${ORG_ID}/reviewHistory`, safeHistoryId), {
          prId: safePrId,
          prNumber: Math.max(1, Math.min(1000000, Math.round(historyEntry.prNumber || 1))),
          prTitle: (historyEntry.prTitle || pr.title || 'PR').slice(0, 240),
          repoId: safeRepoId,
          repoName: (historyEntry.repoName || pr.repoName || 'repo').slice(0, 120),
          qualityScore: Math.max(0, Math.min(100, Math.round(historyEntry.qualityScore))),
          outcome: historyEntry.outcome,
          reviewDurationSec: Math.max(0, Math.min(36000, Math.round(historyEntry.reviewDurationSec))),
          reviewerName: (historyEntry.reviewerName || 'Gemini').slice(0, 120),
          issuesFound: Math.max(0, Math.min(10000, historyEntry.issuesFound)),
          scoreAlgorithmVersion: (historyEntry.scoreAlgorithmVersion || SCORE_ALGORITHM_VERSION).slice(0, 40),
          ownerId: firebaseUser.uid,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      } catch (err) {
        console.error('Firestore review persistence skipped:', err);
      }
    },
    [firebaseUser, cloudSynced, currentUserName],
  );

  const maybeDispatchCriticalAlert = useCallback(
    async (pr, newFindings) => {
      const criticalCount = newFindings.filter((f) => f.severity === 'critical').length;
      const highCount = newFindings.filter((f) => f.severity === 'high').length;
      if (criticalCount + highCount === 0) return;

      const notif = {
        id: `notif-${Date.now()}`,
        title: `${criticalCount > 0 ? 'Critical' : 'High'} finding in ${pr.repoName} #${pr.prNumber}`,
        message: `${criticalCount} critical and ${highCount} high-severity issue(s) detected (Score ${pr.qualityScore}/100).`,
        severity: criticalCount > 0 ? 'critical' : 'warning',
        read: false,
        createdAt: new Date().toISOString(),
        linkPage: 'pr-detail',
        linkPrId: pr.id,
      };
      setNotifications((prev) => [notif, ...prev.slice(0, 24)]);

      if (!settings.notifyOnCriticalFinding || !settings.slackWebhookUrl.trim()) return;
      try {
        await apiFetch('/api/v1/alerts/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            webhookUrl: settings.slackWebhookUrl.trim(),
            repoName: pr.repoFullName || pr.repoName,
            prNumber: pr.prNumber,
            prTitle: pr.title,
            qualityScore: pr.qualityScore,
            criticalCount,
            highCount,
            summary: pr.summary,
            prUrl: pr.githubUrl || undefined,
          }),
        });
      } catch {
        // Non-blocking alert failure
      }
    },
    [settings.notifyOnCriticalFinding, settings.slackWebhookUrl],
  );

  const runLivePrAnalysis = useCallback(
    async (input) => {
      const repo =
        repositories.find((r) => r.id === input.repoId) ??
        repositories[0] ?? {
          id: input.repoId || `repo-custom-${Date.now().toString().slice(-4)}`,
          name: 'custom-review',
          fullName: 'custom-review',
          defaultBranch: input.targetBranch || 'main',
          language: settings.defaultLanguage,
          prCount: 0,
          findingCount: 0,
          qualityScore: 100,
          autoReview: true,
          status: 'connected',
          lastReviewAt: new Date().toISOString(),
          rulesProfile: 'strict',
        };
      const existingPr = input.prId ? pullRequests.find((p) => p.id === input.prId) : undefined;
      const nextPrNumber =
        existingPr?.prNumber ??
        input.prNumber ??
        (pullRequests.length > 0 ? Math.max(...pullRequests.map((p) => p.prNumber)) + 1 : 1);
      const targetPrId = existingPr?.id ?? `pr-${nextPrNumber}`;

      const enabledRuleIds = settings.rules.filter((r) => r.enabled).map((r) => r.id);

      try {
        const res = await apiFetch('/api/v1/reviews/enqueue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prId: targetPrId,
            prNumber: nextPrNumber,
            repoId: repo.id,
            repoName: repo.name,
            prTitle: input.title,
            filePath: input.filePath,
            codeOrDiff: input.codeOrDiff,
            priority: 'high',
            scanMode: input.scanMode || 'smart_delta',
            customGuidelines: settings.customReviewGuidelines || undefined,
            learnedRules: getApplicableRulesPayload(repo.fullName || repo.name),
            recommendationDecisions: getApplicableDecisionsPayload(repo.fullName || repo.name),
            brain: getBrainPayload(),
            model: settings.defaultModel,
            thinkingLevel: settings.thinkingLevel,
            enabledRuleIds,
            scoringWeights: settings.scoringWeights,
            enableTwoPassVerification: settings.enableTwoPassVerification !== false,
            minConfidenceThreshold: settings.minConfidenceThreshold ?? 0.65,
          }),
        });

        const json = await safeReadJson(res);
        if (!res.ok || !json.ok || !json.data?.jobId) {
          throw new Error(json.error || 'Analysis queue rejected request');
        }

        const jobId = String(json.data.jobId);
        upsertQueueJob({
          id: jobId,
          repository: repo.fullName || repo.name,
          prNumber: nextPrNumber,
          prTitle: input.title,
          priority: 'high',
          status: json.data.status || 'queued',
          stage: 'queued',
          stageMessage:
            json.data.position > 0
              ? `Queued (#${json.data.position} in line, max 2 concurrent PRs)`
              : 'Starting review pipeline',
          queuePosition: json.data.position,
          estimatedWaitMs: json.data.estimatedWaitMs,
          createdAt: new Date().toISOString(),
        });
        void refreshQueueSnapshot();

        const finishedJob = await waitForQueuedJob(jobId);
        if (finishedJob.status === 'cancelled' || finishedJob.status === 'superseded') {
          return { ok: false, jobId, error: finishedJob.stageMessage || `Review ${finishedJob.status}` };
        }
        if (finishedJob.status === 'failed' || !finishedJob.result) {
          throw new Error(finishedJob.error || 'Analysis job failed');
        }

        const result = finishedJob.result;
        upsertQueueJob({ ...finishedJob, resultPrId: targetPrId });
        const lines = input.codeOrDiff.split('\n');
        const additions = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).length || lines.length;
        const deletions = lines.filter((l) => l.startsWith('-') && !l.startsWith('---')).length;
        const now = new Date().toISOString();

        const updatedPr = existingPr
          ? {
              ...existingPr,
              qualityScore: result.qualityScore,
              reviewStatus: 'ai_reviewed',
              reviewDurationSec: result.reviewDurationSec,
              summary: result.summary,
              updatedAt: now,
              checks: result.checks,
              secondPassApplied: Boolean(result.secondPassApplied),
              filteredLowConfidenceCount: Number(result.filteredLowConfidenceCount ?? 0),
              walkthrough: result.walkthrough ?? existingPr.walkthrough,
              suggestedTests: result.suggestedTests ?? existingPr.suggestedTests,
              dependencyIssues: result.dependencyIssues ?? existingPr.dependencyIssues,
              repoHealth: result.repoHealth ?? existingPr.repoHealth,
              prioritizedRoadmap: result.prioritizedRoadmap ?? existingPr.prioritizedRoadmap,
              prRiskProfile: result.prRiskProfile ?? existingPr.prRiskProfile,
              incrementalSummary: result.incrementalSummary ?? existingPr.incrementalSummary,
              verifiedFixedFindings: result.verifiedFixedFindings ?? existingPr.verifiedFixedFindings,
              customPolicyActive: result.customPolicyActive ?? existingPr.customPolicyActive,
              memoryTelemetry: result.memoryTelemetry ?? existingPr.memoryTelemetry,
              memoryCapsule: result.memoryCapsule ?? existingPr.memoryCapsule,
              brainInsights: result.brainInsights ?? existingPr.brainInsights,
            }
          : {
              id: targetPrId,
              prNumber: nextPrNumber,
              title: input.title,
              repoId: repo.id,
              repoName: repo.name,
              repoFullName: repo.fullName,
              authorName: currentUserName,
              authorInitials: currentUserInitials,
              sourceBranch: input.sourceBranch,
              targetBranch: input.targetBranch || repo.defaultBranch,
              filesChanged: 1,
              additions,
              deletions,
              commitsCount: 1,
              qualityScore: result.qualityScore,
              reviewStatus: 'ai_reviewed',
              outcome: 'open',
              reviewDurationSec: result.reviewDurationSec,
              summary: result.summary,
              createdAt: now,
              updatedAt: now,
              githubUrl: `https://github.com/${repo.fullName}/pull/${nextPrNumber}`,
              secondPassApplied: Boolean(result.secondPassApplied),
              filteredLowConfidenceCount: Number(result.filteredLowConfidenceCount ?? 0),
              walkthrough: result.walkthrough,
              suggestedTests: result.suggestedTests,
              dependencyIssues: result.dependencyIssues,
              repoHealth: result.repoHealth,
              prioritizedRoadmap: result.prioritizedRoadmap,
              prRiskProfile: result.prRiskProfile,
              incrementalSummary: result.incrementalSummary,
              verifiedFixedFindings: result.verifiedFixedFindings,
              customPolicyActive: result.customPolicyActive,
              memoryTelemetry: result.memoryTelemetry,
              memoryCapsule: result.memoryCapsule,
              brainInsights: result.brainInsights,
              files: [
                {
                  path: input.filePath,
                  status: 'modified',
                  additions,
                  deletions,
                  patch: input.codeOrDiff,
                },
              ],
              commits: [
                {
                  sha: Math.random().toString(16).slice(2, 9),
                  message: input.title,
                  author: currentUserName,
                  timestamp: now,
                },
              ],
              checks: result.checks,
            };

        setPullRequests((prev) =>
          existingPr ? prev.map((p) => (p.id === targetPrId ? updatedPr : p)) : [updatedPr, ...prev],
        );

        setFindings((prev) => [
          ...result.findings,
          ...prev.filter((f) => f.prId !== targetPrId),
        ]);
        mergeIncomingDecisions(result.recommendationDecisions);
        ingestScanBrainInsights(result.brainInsights);

        const historyEntry = {
          id: `rh-${nextPrNumber}-${Date.now()}`,
          prId: targetPrId,
          prNumber: nextPrNumber,
          prTitle: updatedPr.title,
          repoId: repo.id,
          repoName: repo.name,
          qualityScore: result.qualityScore,
          outcome: updatedPr.outcome,
          reviewDurationSec: result.reviewDurationSec,
          reviewerName: `Gemini (${result.modelUsed})`,
          issuesFound: result.findings.length,
          improved: result.qualityScore >= settings.qualityScoreThreshold,
          scoreAlgorithmVersion: result.algorithmVersion || SCORE_ALGORITHM_VERSION,
          reviewedAt: now,
        };
        setReviewHistory((prev) => [historyEntry, ...prev]);

        if (!existingPr) {
          setRepositories((prev) =>
            prev.map((r) =>
              r.id === repo.id
                ? {
                    ...r,
                    prCount: r.prCount + 1,
                    lastReviewAt: now,
                  }
                : r,
            ),
          );
        }

        appendAuditLog(
          existingPr ? 'PR_REREVIEWED' : 'PR_REVIEWED',
          'PullRequest',
          targetPrId,
          `Score ${result.qualityScore}/100 with ${result.findings.length} finding(s) via ${result.modelUsed} (${result.aiStatus}).`,
        );

        void persistReviewToFirestore(updatedPr, result.findings, historyEntry, {
          ...repo,
          prCount: existingPr ? repo.prCount : repo.prCount + 1,
        });
        void maybeDispatchCriticalAlert(updatedPr, result.findings);
        void refreshAiHealth();

        pushToast({
          type: result.aiStatus === 'completed' ? 'success' : 'warning',
          title: `PR #${nextPrNumber} Review Complete (${result.qualityScore}/100)`,
          description:
            result.aiStatus === 'completed'
              ? `Detected ${result.findings.length} issue(s) using static analysis + ${result.modelUsed}.`
              : `Static analysis detected ${result.findings.length} issue(s). Gemini API returned an upstream notice.`,
        });

        return { ok: true, prId: targetPrId, jobId };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to execute code review pipeline';
        pushToast({ type: 'error', title: 'Review Pipeline Error', description: message });
        return { ok: false, error: message };
      }
    },
    [
      repositories,
      pullRequests,
      settings,
      currentUserName,
      currentUserInitials,
      upsertQueueJob,
      refreshQueueSnapshot,
      waitForQueuedJob,
      appendAuditLog,
      getApplicableRulesPayload,
      getApplicableDecisionsPayload,
      getBrainPayload,
      ingestScanBrainInsights,
      mergeIncomingDecisions,
      persistReviewToFirestore,
      maybeDispatchCriticalAlert,
      refreshAiHealth,
      pushToast,
    ],
  );

  const updatePrOutcome = useCallback(
    async (prId, outcome, comment) => {
      if (currentRole === 'Developer') {
        pushToast({
          type: 'error',
          title: 'Permission Denied (RBAC)',
          description: 'Only Admins, Tech Leads, or Reviewers can approve or request changes on pull requests.',
        });
        return;
      }

      const targetPr = pullRequests.find((p) => p.id === prId);
      if (!targetPr) return;

      const now = new Date().toISOString();
      setPullRequests((prev) =>
        prev.map((p) =>
          p.id === prId
            ? {
                ...p,
                outcome,
                reviewStatus: outcome === 'changes_requested' ? 'needs_review' : 'ai_reviewed',
                updatedAt: now,
              }
            : p,
        ),
      );

      setReviewHistory((prev) => [
        {
          id: `rh-${targetPr.prNumber}-${Date.now()}`,
          prId,
          prNumber: targetPr.prNumber,
          prTitle: targetPr.title,
          repoId: targetPr.repoId,
          repoName: targetPr.repoName,
          qualityScore: targetPr.qualityScore,
          outcome,
          reviewDurationSec: targetPr.reviewDurationSec,
          reviewerName: currentUserName,
          issuesFound: findings.filter((f) => f.prId === prId && f.status === 'open').length,
          improved: outcome === 'approved',
          scoreAlgorithmVersion: SCORE_ALGORITHM_VERSION,
          reviewedAt: now,
        },
        ...prev,
      ]);

      const nextStatus = outcome === 'changes_requested' ? 'needs_review' : 'ai_reviewed';
      if (firebaseUser && cloudSynced) {
        const safePrId = sanitizeFirestoreId(prId);
        updateDoc(doc(db, `orgs/${ORG_ID}/pullRequests`, safePrId), {
          outcome,
          reviewStatus: nextStatus,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      appendAuditLog(
        outcome === 'approved' ? 'PR_APPROVED' : 'PR_CHANGES_REQUESTED',
        'PullRequest',
        prId,
        `${outcome.replace('_', ' ')} on PR #${targetPr.prNumber}: ${comment || 'Confirmed by reviewer.'}`,
      );

      pushToast({
        type: outcome === 'approved' ? 'success' : 'warning',
        title: outcome === 'approved' ? `PR #${targetPr.prNumber} Approved` : `Changes Requested on PR #${targetPr.prNumber}`,
        description: comment || 'Review decision recorded in audit log and review history.',
      });
    },
    [currentRole, pullRequests, currentUserName, findings, firebaseUser, cloudSynced, appendAuditLog, pushToast],
  );

  const updateFindingStatus = useCallback(
    async (findingId, status) => {
      const target = findings.find((f) => f.id === findingId);
      if (!target) return;

      const resolvedTimestamp = status === 'resolved' ? new Date().toISOString() : undefined;
      const updatedFindings = findings.map((f) =>
        f.id === findingId
          ? {
              ...f,
              status,
              resolvedAt: status === 'resolved' ? resolvedTimestamp : status === 'open' ? undefined : f.resolvedAt,
            }
          : f,
      );
      setFindings(updatedFindings);

      // Recompute deterministic PR quality score based on active open findings
      const prFindings = updatedFindings.filter((f) => f.prId === target.prId);
      const recalculated = calculateQualityScore(prFindings, settings.scoringWeights);
      const updatedRoadmap = buildPrioritizedRoadmap(prFindings);

      setPullRequests((prev) =>
        prev.map((p) =>
          p.id === target.prId
            ? {
                ...p,
                qualityScore: recalculated.score,
                prioritizedRoadmap: updatedRoadmap,
                updatedAt: new Date().toISOString(),
              }
            : p,
        ),
      );

      if (firebaseUser && cloudSynced) {
        updateDoc(doc(db, `orgs/${ORG_ID}/findings`, sanitizeFirestoreId(findingId)), {
          status,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        updateDoc(doc(db, `orgs/${ORG_ID}/pullRequests`, sanitizeFirestoreId(target.prId)), {
          qualityScore: Math.max(0, Math.min(100, Math.round(recalculated.score))),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      if (status === 'resolved') {
        syncDecisionFromFindingAction(target, 'applied_by_dev');
      } else if (status === 'false_positive') {
        syncDecisionFromFindingAction(target, 'rejected_false_positive');
      } else if (status === 'open') {
        syncDecisionFromFindingAction(target, 'recommended');
      }

      appendAuditLog('FINDING_STATUS_CHANGED', 'ReviewFinding', findingId, `Marked '${target.title}' as ${status}.`);
      pushToast({
        type: 'success',
        title: `Finding marked as ${status.replace('_', ' ')}`,
        description: `PR #${target.prNumber} quality score updated to ${recalculated.score}/100.`,
      });
    },
    [
      findings,
      settings.scoringWeights,
      firebaseUser,
      cloudSynced,
      syncDecisionFromFindingAction,
      appendAuditLog,
      pushToast,
    ],
  );

  const bulkUpdateFindingStatus = useCallback(
    async (findingIds, status) => {
      const idSet = new Set(findingIds);
      if (idSet.size === 0) return;
      const targets = findings.filter((f) => idSet.has(f.id));
      if (targets.length === 0) return;

      const resolvedTimestamp = status === 'resolved' ? new Date().toISOString() : undefined;
      const updatedFindings = findings.map((f) =>
        idSet.has(f.id)
          ? {
              ...f,
              status,
              resolvedAt:
                status === 'resolved'
                  ? resolvedTimestamp
                  : status === 'open'
                    ? undefined
                    : f.resolvedAt,
            }
          : f,
      );
      setFindings(updatedFindings);

      const affectedPrIds = new Set(targets.map((t) => t.prId));
      const scoreByPrId = new Map();
      const roadmapByPrId = new Map();

      for (const prId of affectedPrIds) {
        const prFindings = updatedFindings.filter((f) => f.prId === prId);
        const recalculated = calculateQualityScore(prFindings, settings.scoringWeights);
        scoreByPrId.set(prId, recalculated.score);
        roadmapByPrId.set(prId, buildPrioritizedRoadmap(prFindings));
      }

      const nowIso = new Date().toISOString();
      setPullRequests((prev) =>
        prev.map((p) =>
          affectedPrIds.has(p.id)
            ? {
                ...p,
                qualityScore: scoreByPrId.get(p.id) ?? p.qualityScore,
                prioritizedRoadmap: roadmapByPrId.get(p.id) ?? p.prioritizedRoadmap,
                updatedAt: nowIso,
              }
            : p,
        ),
      );

      for (const target of targets) {
        if (firebaseUser && cloudSynced) {
          updateDoc(doc(db, `orgs/${ORG_ID}/findings`, sanitizeFirestoreId(target.id)), {
            status,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        if (status === 'resolved') {
          syncDecisionFromFindingAction(target, 'applied_by_dev');
        } else if (status === 'false_positive') {
          syncDecisionFromFindingAction(target, 'rejected_false_positive');
        } else if (status === 'open') {
          syncDecisionFromFindingAction(target, 'recommended');
        }
      }

      if (firebaseUser && cloudSynced) {
        for (const [prId, score] of scoreByPrId.entries()) {
          updateDoc(doc(db, `orgs/${ORG_ID}/pullRequests`, sanitizeFirestoreId(prId)), {
            qualityScore: Math.max(0, Math.min(100, Math.round(score))),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      }

      appendAuditLog(
        'FINDING_BULK_STATUS_CHANGED',
        'ReviewFinding',
        Array.from(idSet).slice(0, 5).join(','),
        `Marked ${targets.length} finding(s) as ${status}.`,
      );
      pushToast({
        type: 'success',
        title: `${targets.length} finding${targets.length === 1 ? '' : 's'} marked as ${status.replace('_', ' ')}`,
        description: `Updated ${affectedPrIds.size} PR quality score${affectedPrIds.size === 1 ? '' : 's'} and synced AI Decision Memory.`,
      });
    },
    [
      findings,
      settings.scoringWeights,
      firebaseUser,
      cloudSynced,
      syncDecisionFromFindingAction,
      appendAuditLog,
      pushToast,
    ],
  );

  const addFindingNote = useCallback(
    async (findingId, content) => {
      const trimmed = content.trim();
      if (!trimmed) return;
      const note = {
        id: `note-${Date.now()}`,
        findingId,
        authorId: firebaseUser?.uid || 'u-vk',
        authorName: currentUserName,
        content: trimmed,
        createdAt: new Date().toISOString(),
      };
      setFindings((prev) =>
        prev.map((f) => (f.id === findingId ? { ...f, notes: [...(f.notes || []), note] } : f)),
      );
      if (firebaseUser && cloudSynced) {
        setDoc(doc(db, `orgs/${ORG_ID}/findingNotes`, sanitizeFirestoreId(note.id)), {
          findingId: sanitizeFirestoreId(findingId),
          authorId: firebaseUser.uid,
          authorName: currentUserName.slice(0, 120),
          content: trimmed.slice(0, 1000),
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
      appendAuditLog('FINDING_NOTE_ADDED', 'ReviewFinding', findingId, trimmed.slice(0, 140));
      pushToast({ type: 'success', title: 'Internal note added' });
    },
    [firebaseUser, cloudSynced, currentUserName, appendAuditLog, pushToast],
  );

  const addInlineCodeNote = useCallback(
    async ({ prId, filePath, lineNumber, noteContent, oldCodeLine, suggestedCode, severity }) => {
      const trimmedNote = noteContent.trim();
      const trimmedSuggestion = (suggestedCode || '').trim();
      if (!trimmedNote && !trimmedSuggestion) return;

      const targetPr = pullRequests.find((p) => p.id === prId);
      const safeLine = Math.max(1, Math.round(lineNumber || 1));
      const formattedNoteText = trimmedSuggestion
        ? `${trimmedNote || 'Suggested code change on this line:'}\n\`\`\`suggestion\n${trimmedSuggestion}\n\`\`\``
        : trimmedNote;

      const existingFinding = findings.find(
        (f) =>
          f.prId === prId &&
          f.lineNumber === safeLine &&
          (f.filePath === filePath ||
            filePath.endsWith(f.filePath) ||
            f.filePath.endsWith(filePath)),
      );

      if (existingFinding) {
        const note = {
          id: `note-${Date.now()}`,
          findingId: existingFinding.id,
          authorId: firebaseUser?.uid || 'u-vk',
          authorName: currentUserName,
          content: formattedNoteText,
          createdAt: new Date().toISOString(),
        };
        setFindings((prev) =>
          prev.map((f) =>
            f.id === existingFinding.id
              ? {
                  ...f,
                  suggestedFixAfter: trimmedSuggestion || f.suggestedFixAfter,
                  suggestedFixBefore: oldCodeLine?.trim() || f.suggestedFixBefore,
                  notes: [...(f.notes || []), note],
                }
              : f,
          ),
        );
        if (firebaseUser && cloudSynced) {
          setDoc(doc(db, `orgs/${ORG_ID}/findingNotes`, sanitizeFirestoreId(note.id)), {
            findingId: sanitizeFirestoreId(existingFinding.id),
            authorId: firebaseUser.uid,
            authorName: currentUserName.slice(0, 120),
            content: formattedNoteText.slice(0, 1000),
            createdAt: serverTimestamp(),
          }).catch(() => {});
        }
        appendAuditLog(
          'INLINE_CODE_NOTE_ADDED',
          'ReviewFinding',
          existingFinding.id,
          `Line ${safeLine} (${filePath}): ${trimmedNote.slice(0, 120)}`,
        );
        pushToast({
          type: 'success',
          title: `Inline Note Added (${filePath}:${safeLine})`,
          description: 'Visible directly in the code diff, findings list, and PR report.',
        });
        return;
      }

      const newFindingId = `f-inline-${prId}-${safeLine}-${Date.now().toString().slice(-5)}`;
      const note = {
        id: `note-${Date.now()}`,
        findingId: newFindingId,
        authorId: firebaseUser?.uid || 'u-vk',
        authorName: currentUserName,
        content: formattedNoteText,
        createdAt: new Date().toISOString(),
      };

      const inlineFinding = {
        id: newFindingId,
        prId,
        prNumber: targetPr?.prNumber ?? 1,
        repoId: targetPr?.repoId ?? 'repo-inline',
        repoName: targetPr?.repoName ?? 'repository',
        severity: severity || 'medium',
        category: 'maintainability',
        title:
          trimmedNote.split('\n')[0].slice(0, 110) ||
          `Reviewer inline code note at ${filePath}:${safeLine}`,
        description:
          trimmedNote ||
          `Inline code suggestion added by ${currentUserName} at ${filePath}:${safeLine}.`,
        whyItMatters: `Inline reviewer guidance added directly on line ${safeLine} of ${filePath} so the author can address this code change before merge.`,
        filePath,
        lineNumber: safeLine,
        source: 'static_analysis',
        confidence: 1,
        status: 'open',
        isActionable: true,
        detectedAt: new Date().toISOString(),
        suggestedFixBefore: oldCodeLine?.trim() || undefined,
        suggestedFixAfter: trimmedSuggestion || undefined,
        notes: [note],
      };

      setFindings((prev) => [inlineFinding, ...prev]);

      if (firebaseUser && cloudSynced) {
        const safeFindingId = sanitizeFirestoreId(newFindingId);
        setDoc(doc(db, `orgs/${ORG_ID}/findings`, safeFindingId), {
          prId: sanitizeFirestoreId(prId),
          prNumber: Math.max(1, Math.min(1000000, Math.round(inlineFinding.prNumber))),
          repoId: sanitizeFirestoreId(inlineFinding.repoId),
          repoName: inlineFinding.repoName.slice(0, 120),
          severity: inlineFinding.severity,
          category: 'maintainability',
          title: inlineFinding.title.slice(0, 240),
          description: inlineFinding.description.slice(0, 2000),
          filePath: filePath.slice(0, 300),
          lineNumber: safeLine,
          source: 'static_analysis',
          confidence: 1,
          status: 'open',
          ownerId: firebaseUser.uid,
          ...(inlineFinding.suggestedFixBefore
            ? { suggestedFixBefore: inlineFinding.suggestedFixBefore.slice(0, 2000) }
            : {}),
          ...(inlineFinding.suggestedFixAfter
            ? { suggestedFixAfter: inlineFinding.suggestedFixAfter.slice(0, 2000) }
            : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});

        setDoc(doc(db, `orgs/${ORG_ID}/findingNotes`, sanitizeFirestoreId(note.id)), {
          findingId: safeFindingId,
          authorId: firebaseUser.uid,
          authorName: currentUserName.slice(0, 120),
          content: formattedNoteText.slice(0, 1000),
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }

      appendAuditLog(
        'INLINE_CODE_NOTE_CREATED',
        'ReviewFinding',
        newFindingId,
        `Added inline note on ${filePath}:${safeLine}`,
      );
      pushToast({
        type: 'success',
        title: `Inline Code Note Saved (${filePath}:${safeLine})`,
        description: 'Developer can now see your note directly on this line of code.',
      });
    },
    [pullRequests, findings, firebaseUser, cloudSynced, currentUserName, appendAuditLog, pushToast],
  );

  const addRepository = useCallback(
    async (input) => {
      if (currentRole !== 'Admin') {
        pushToast({ type: 'error', title: 'Admin access required', description: 'Only Admins can connect repositories.' });
        return;
      }
      const slug = input.name
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, '-')
        .replace(/-+/g, '-');
      const newRepo = {
        id: `repo-${slug}-${Date.now().toString().slice(-4)}`,
        name: slug,
        fullName: `techplatform/${slug}`,
        defaultBranch: input.defaultBranch || 'main',
        language: input.language || 'Node.js / TypeScript',
        prCount: 0,
        findingCount: 0,
        qualityScore: 100,
        autoReview: input.autoReview,
        status: 'connected',
        lastReviewAt: new Date().toISOString(),
        rulesProfile: input.rulesProfile,
      };
      setRepositories((prev) => [newRepo, ...prev]);

      if (firebaseUser && cloudSynced) {
        try {
          await setDoc(doc(db, `orgs/${ORG_ID}/repositories`, newRepo.id), {
            name: newRepo.name,
            fullName: newRepo.fullName,
            defaultBranch: newRepo.defaultBranch,
            language: newRepo.language,
            prCount: 0,
            findingCount: 0,
            qualityScore: 100,
            autoReview: newRepo.autoReview,
            status: 'connected',
            ownerId: firebaseUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          console.error('Firestore repo write error:', err);
        }
      }

      appendAuditLog('REPOSITORY_CONNECTED', 'Repository', newRepo.id, `Connected ${newRepo.fullName}`);
      pushToast({ type: 'success', title: 'Repository connected', description: `${newRepo.fullName} is now monitored.` });
    },
    [currentRole, firebaseUser, cloudSynced, appendAuditLog, pushToast],
  );

  const updateRepository = useCallback(
    async (repoId, patch) => {
      setRepositories((prev) => prev.map((r) => (r.id === repoId ? { ...r, ...patch } : r)));
      if (firebaseUser && cloudSynced && typeof patch.autoReview === 'boolean') {
        try {
          await updateDoc(doc(db, `orgs/${ORG_ID}/repositories`, repoId), {
            autoReview: patch.autoReview,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking fallback
        }
      }
      pushToast({ type: 'success', title: 'Repository configuration saved' });
    },
    [firebaseUser, cloudSynced, pushToast],
  );

  const disconnectRepository = useCallback(
    async (repoId) => {
      if (currentRole !== 'Admin') {
        pushToast({ type: 'error', title: 'Admin access required', description: 'Only Admins can disconnect repositories.' });
        return;
      }
      const target = repositories.find((r) => r.id === repoId);
      setRepositories((prev) => prev.filter((r) => r.id !== repoId));
      appendAuditLog('REPOSITORY_DISCONNECTED', 'Repository', repoId, `Disconnected ${target?.fullName ?? repoId}`);
      pushToast({ type: 'info', title: 'Repository disconnected', description: target?.fullName });
    },
    [currentRole, repositories, appendAuditLog, pushToast],
  );

  const inviteTeamMember = useCallback(
    async ({ name, email, role }) => {
      if (currentRole !== 'Admin') {
        pushToast({ type: 'error', title: 'Admin access required', description: 'Only Admins can invite team members.' });
        return;
      }
      const parts = name.trim().split(/\s+/);
      const initials =
        parts.length >= 2
          ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
          : name.slice(0, 2).toUpperCase();
      const tones = ['blue', 'teal', 'amber', 'rose', 'slate'];
      const member = {
        id: `tm-${Date.now()}`,
        uid: `u-${Date.now()}`,
        name: name.trim(),
        initials,
        handle: `@${email.split('@')[0].replace(/[^a-z0-9]/gi, '')}`,
        email: email.trim(),
        role,
        status: 'active',
        prsReviewed: 0,
        avgScore: 0,
        findingsRaised: 0,
        lastActivity: new Date().toISOString(),
        avatarTone: tones[teamMembers.length % tones.length],
      };
      setTeamMembers((prev) => [member, ...prev]);
      appendAuditLog('MEMBER_INVITED', 'TeamMember', member.id, `Invited ${member.name} as ${role}`);
      pushToast({ type: 'success', title: 'Invitation created', description: `${member.name} added as ${role}.` });
    },
    [currentRole, teamMembers.length, appendAuditLog, pushToast],
  );

  const updateTeamMemberRole = useCallback(
    async (memberId, role) => {
      if (currentRole !== 'Admin') {
        pushToast({ type: 'error', title: 'Admin access required', description: 'Only Admins can modify member roles.' });
        return;
      }
      setTeamMembers((prev) => prev.map((m) => (m.id === memberId ? { ...m, role } : m)));
      appendAuditLog('MEMBER_ROLE_CHANGED', 'TeamMember', memberId, `Updated role to ${role}`);
      pushToast({ type: 'success', title: 'Role updated', description: `Member role changed to ${role}.` });
    },
    [currentRole, appendAuditLog, pushToast],
  );

  const toggleTeamMemberStatus = useCallback(
    async (memberId) => {
      if (currentRole !== 'Admin') {
        pushToast({ type: 'error', title: 'Admin access required', description: 'Only Admins can deactivate or reactivate members.' });
        return;
      }
      setTeamMembers((prev) =>
        prev.map((m) =>
          m.id === memberId ? { ...m, status: m.status === 'active' ? 'inactive' : 'active' } : m,
        ),
      );
      appendAuditLog('MEMBER_STATUS_TOGGLED', 'TeamMember', memberId, 'Updated active membership status');
      pushToast({ type: 'info', title: 'Member status updated' });
    },
    [currentRole, appendAuditLog, pushToast],
  );

  const updateIntegration = useCallback(
    async (providerId, patch) => {
      if (currentRole !== 'Admin') {
        pushToast({ type: 'error', title: 'Admin access required', description: 'Only Admins can manage integrations.' });
        return;
      }
      setIntegrations((prev) => prev.map((item) => (item.id === providerId ? { ...item, ...patch } : item)));
      appendAuditLog('INTEGRATION_UPDATED', 'Integration', providerId, `Updated integration status to ${patch.status ?? 'configured'}`);
      pushToast({ type: 'success', title: 'Integration updated' });
    },
    [currentRole, appendAuditLog, pushToast],
  );

  const saveSettings = useCallback(
    async (next) => {
      if (currentRole !== 'Admin' && currentRole !== 'Tech Lead') {
        pushToast({ type: 'error', title: 'Permission denied', description: 'Only Admins or Tech Leads can save review settings.' });
        return;
      }
      setSettings(next);
      saveLocalPrefs({
        customReviewGuidelines: next.customReviewGuidelines,
        slackWebhookUrl: next.slackWebhookUrl,
        enableTwoPassVerification: next.enableTwoPassVerification !== false,
        minConfidenceThreshold: next.minConfidenceThreshold ?? 0.65,
        useGitHubCommitSuggestions: next.useGitHubCommitSuggestions !== false,
      });
      if (firebaseUser && cloudSynced && currentRole === 'Admin') {
        try {
          await updateDoc(doc(db, 'orgs', ORG_ID), {
            name: next.organizationName,
            defaultLanguage: next.defaultLanguage,
            qualityScoreThreshold: next.qualityScoreThreshold,
            autoReview: next.autoReview,
            inlineComments: next.inlineComments,
            includeSuggestions: next.includeSuggestions,
            failOnHighSeverity: next.failOnHighSeverity,
            defaultModel: next.defaultModel,
            thinkingLevel: next.thinkingLevel,
            timeoutMs: next.timeoutMs,
            maxRetries: next.maxRetries,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          console.error('Settings Firestore save skipped:', err);
        }
      }
      appendAuditLog('SETTINGS_SAVED', 'OrganizationSettings', ORG_ID, `Threshold=${next.qualityScoreThreshold}, Model=${next.defaultModel}`);
      pushToast({ type: 'success', title: 'Settings saved', description: 'Review rules, accuracy thresholds, and alert preferences updated.' });
    },
    [currentRole, firebaseUser, cloudSynced, appendAuditLog, pushToast],
  );

  const resetSettings = useCallback(() => {
    setSettings(INITIAL_SETTINGS);
    saveLocalPrefs({
      customReviewGuidelines: INITIAL_SETTINGS.customReviewGuidelines,
      slackWebhookUrl: INITIAL_SETTINGS.slackWebhookUrl,
      enableTwoPassVerification: INITIAL_SETTINGS.enableTwoPassVerification ?? true,
      minConfidenceThreshold: INITIAL_SETTINGS.minConfidenceThreshold ?? 0.65,
      useGitHubCommitSuggestions: INITIAL_SETTINGS.useGitHubCommitSuggestions ?? true,
    });
    pushToast({ type: 'info', title: 'Settings reset to defaults' });
  }, [pushToast]);

  const connectGitHubOAuth = useCallback(
    async (options) => {
      clearActiveOAuthFlow();
      activeOAuthFlowRef.current.completed = false;

      // Open the popup synchronously inside the user click handler so browsers keep window.opener and do not block it
      const popup = window.open(
        'about:blank',
        'github_oauth_popup',
        'width=640,height=740,scrollbars=yes,resizable=yes',
      );
      if (!popup) {
        const msg = 'Popup blocked by browser. Please allow popups for this site and click Connect GitHub again.';
        if (!options?.suppressErrorToast) {
          pushToast({ type: 'warning', title: 'Allow Popups', description: msg });
        }
        return { ok: false, error: msg };
      }

      try {
        popup.document.write(
          '<!doctype html><html><body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#334155;"><p>Connecting to GitHub...</p></body></html>',
        );
        popup.document.close();
      } catch {
        // Ignore if popup is on a different context
      }

      try {
        const res = await apiFetch('/api/v1/github/auth/url', { credentials: 'include' });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok || !json.data?.url) {
          try {
            popup.close();
          } catch {
            // Ignore
          }
          const msg = json.error || 'GitHub OAuth is not configured yet.';
          if (!options?.suppressErrorToast) {
            pushToast({ type: 'warning', title: 'GitHub OAuth Setup Needed', description: msg });
          }
          return { ok: false, error: msg };
        }

        const pollToken = typeof json.data.pollToken === 'string' ? json.data.pollToken : null;
        const flow = activeOAuthFlowRef.current;
        flow.popup = popup;
        flow.pollToken = pollToken;
        flow.completed = false;

        try {
          popup.location.replace(json.data.url);
        } catch {
          popup.location.href = json.data.url;
        }

        const pollOAuthCompletion = async () => {
          const active = activeOAuthFlowRef.current;
          if (active.completed || active.pollInFlight) return active.completed;
          active.pollInFlight = true;
          try {
            if (active.pollToken) {
              const pollRes = await apiFetch('/api/v1/github/auth/poll', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Requested-With': 'XMLHttpRequest',
                },
                credentials: 'include',
                body: JSON.stringify({ pollToken: active.pollToken }),
              });
              if (pollRes.ok) {
                const pollJson = await safeReadJson(pollRes);
                if (pollJson?.ok && pollJson.data?.status === 'completed' && pollJson.data.user) {
                  applyGitHubOAuthSuccess({
                    user: pollJson.data.user,
                    sessionToken:
                      typeof pollJson.data.sessionToken === 'string' ? pollJson.data.sessionToken : null,
                  });
                  return true;
                }
                if (pollJson?.ok && pollJson.data?.status === 'error') {
                  applyGitHubOAuthError(String(pollJson.data.error || 'GitHub authorization failed.'));
                  return true;
                }
              }
            }

            // Fallback check via unpartitioned gh_session cookie
            const statusRes = await apiFetch('/api/v1/github/status', {
              headers: buildGitHubHeaders(),
              credentials: 'include',
            });
            if (statusRes.ok) {
              const statusJson = await safeReadJson(statusRes);
              if (statusJson?.ok && statusJson.data?.connected && statusJson.data?.user) {
                applyGitHubOAuthSuccess({ user: statusJson.data.user });
                return true;
              }
            }
          } catch {
            // Transient network error; continue polling
          } finally {
            active.pollInFlight = false;
          }
          return false;
        };

        const checkPopupAndPoll = async () => {
          const active = activeOAuthFlowRef.current;
          if (active.completed) return;
          const closed = Boolean(active.popup?.closed);
          const done = await pollOAuthCompletion();
          if (!done && closed && !active.completed) {
            window.setTimeout(async () => {
              const finalDone = await pollOAuthCompletion();
              if (!finalDone && !activeOAuthFlowRef.current.completed) {
                clearActiveOAuthFlow();
              }
            }, 300);
          }
        };

        const onFocusOrVisible = () => {
          if (document.visibilityState === 'hidden') return;
          void checkPopupAndPoll();
        };
        window.addEventListener('focus', onFocusOrVisible);
        document.addEventListener('visibilitychange', onFocusOrVisible);
        flow.cleanupListeners = () => {
          window.removeEventListener('focus', onFocusOrVisible);
          document.removeEventListener('visibilitychange', onFocusOrVisible);
        };

        flow.intervalId = window.setInterval(() => {
          void checkPopupAndPoll();
        }, 1000);
        flow.timeoutId = window.setTimeout(() => {
          clearActiveOAuthFlow();
        }, 180_000);

        return { ok: true };
      } catch (err) {
        try {
          popup.close();
        } catch {
          // Ignore
        }
        clearActiveOAuthFlow();
        const msg = err instanceof Error ? err.message : 'Unable to start GitHub OAuth flow.';
        if (!options?.suppressErrorToast) {
          pushToast({ type: 'error', title: 'GitHub OAuth Failed', description: msg });
        }
        return { ok: false, error: msg };
      }
    },
    [
      applyGitHubOAuthError,
      applyGitHubOAuthSuccess,
      buildGitHubHeaders,
      clearActiveOAuthFlow,
      pushToast,
    ],
  );

  const disconnectGitHubOAuth = useCallback(async () => {
    try {
      await apiFetch('/api/v1/github/disconnect', {
        method: 'POST',
        headers: buildGitHubHeaders(),
        credentials: 'include',
      });
    } catch {
      // Ignore network errors on logout
    }
    setGithubSessionToken(null);
    setGithubStatus((prev) => ({ ...prev, connected: false, user: null }));
    pushToast({ type: 'info', title: 'GitHub Disconnected', description: 'Your GitHub session has been cleared.' });
  }, [buildGitHubHeaders, pushToast]);

  const fetchMyGitHubRepos = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/github/repos', {
        headers: buildGitHubHeaders(),
        credentials: 'include',
      });
      const json = await safeReadJson(res);
      if (!res.ok || !json.ok) {
        return { ok: false, repos: [], error: json.error || 'Unable to load GitHub repositories.' };
      }
      return { ok: true, repos: json.data.repos || [] };
    } catch (err) {
      return {
        ok: false,
        repos: [],
        error: err instanceof Error ? err.message : 'Unable to reach server.',
      };
    }
  }, [buildGitHubHeaders]);

  const fetchGitHubReposByUsername = useCallback(
    async (username) => {
      const clean = username.trim().replace(/^@/, '');
      if (!clean) {
        return { ok: false, repos: [], error: 'Enter a GitHub username or organization name.' };
      }
      try {
        const res = await apiFetch(`/api/v1/github/users/${encodeURIComponent(clean)}/repos`, {
          headers: buildGitHubHeaders(),
          credentials: 'include',
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok) {
          return {
            ok: false,
            repos: [],
            error: json.error || 'Could not load repositories for that GitHub username.',
          };
        }
        return { ok: true, repos: json.data.repos || [] };
      } catch (err) {
        return {
          ok: false,
          repos: [],
          error: err instanceof Error ? err.message : 'Unable to reach server.',
        };
      }
    },
    [buildGitHubHeaders],
  );

  const importManyGitHubRepos = useCallback(
    (incomingRepos, opts) => {
      if (!incomingRepos.length) return;
      const now = new Date().toISOString();
      let addedCount = 0;
      setRepositories((prev) => {
        const existingByKey = new Map(prev.map((r) => [r.fullName.toLowerCase(), r]));
        const nextList = [];
        for (const repo of incomingRepos) {
          const key = repo.fullName.toLowerCase();
          const existing = existingByKey.get(key);
          if (existing) {
            nextList.push(existing);
            existingByKey.delete(key);
          } else {
            addedCount += 1;
            const repoId = `gh-${repo.owner}-${repo.name}`.replace(/[^a-zA-Z0-9_-]/g, '-');
            nextList.push({
              id: repoId,
              name: repo.name,
              fullName: repo.fullName,
              language: repo.language || 'Code',
              defaultBranch: repo.defaultBranch || 'main',
              status: 'connected',
              prCount: 0,
              findingCount: 0,
              qualityScore: 100,
              autoReview: true,
              rulesProfile: 'strict',
              lastReviewAt: repo.updatedAt || now,
            });
          }
        }
        // Keep any other previously connected repos at the end
        for (const remaining of existingByKey.values()) {
          nextList.push(remaining);
        }
        return nextList;
      });
      if (!opts?.silent && addedCount > 0) {
        pushToast({
          type: 'success',
          title: `Synced ${addedCount} GitHub repository(ies)`,
          description: 'Your repositories are now ready for live AI code reviews.',
        });
      }
    },
    [pushToast],
  );

  const importGitHubRepo = useCallback(
    (repo) => {
      importManyGitHubRepos([repo], { silent: true });
      appendAuditLog('GITHUB_REPO_IMPORTED', 'Repository', repo.fullName, `Imported ${repo.fullName} from GitHub.`);
      pushToast({
        type: 'success',
        title: `Imported ${repo.fullName}`,
        description: 'Repository added to your workspace. Click Analyze Now to run a live AI review.',
      });
    },
    [importManyGitHubRepos, appendAuditLog, pushToast],
  );

  // Automatically sync the authenticated user's real GitHub repositories into workspace state
  useEffect(() => {
    if (!githubStatus.connected) return;
    let cancelled = false;
    setSyncingGitHubRepos(true);
    void fetchMyGitHubRepos().then((res) => {
      if (cancelled) return;
      setSyncingGitHubRepos(false);
      if (res.ok && res.repos.length > 0) {
        importManyGitHubRepos(res.repos, { silent: true });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [githubStatus.connected, githubStatus.user?.login, fetchMyGitHubRepos, importManyGitHubRepos]);

  // Keep GitHub integration card synced with live OAuth status and real connected repository count
  useEffect(() => {
    setIntegrations((prev) =>
      prev.map((item) =>
        item.provider === 'github'
          ? {
              ...item,
              status: githubStatus.connected || repositories.length > 0 ? 'connected' : 'available',
              installationId: githubStatus.user ? `@${githubStatus.user.login}` : undefined,
              connectedReposCount: repositories.length,
              lastHealthCheckAt: githubStatus.connected ? new Date().toISOString() : item.lastHealthCheckAt,
            }
          : item,
      ),
    );
  }, [githubStatus.connected, githubStatus.user, repositories.length]);

  const fetchGitHubRepoInfo = useCallback(
    async (repoInput) => {
      try {
        const res = await apiFetch(
          `/api/v1/github/repo-info?repo=${encodeURIComponent(repoInput.trim())}`,
          {
            headers: buildGitHubHeaders(),
            credentials: 'include',
          },
        );
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok) {
          return { ok: false, error: json.error || 'Repository lookup failed.' };
        }
        return { ok: true, repo: json.data.repo, pulls: json.data.pulls || [] };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to reach server.' };
      }
    },
    [buildGitHubHeaders],
  );

  const analyzeGitHubTarget = useCallback(
    async (input) => {
      const enabledRuleIds = settings.rules.filter((r) => r.enabled).map((r) => r.id);
      try {
        const res = await apiFetch('/api/v1/github/analyze-async', {
          method: 'POST',
          headers: buildGitHubHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'include',
          body: JSON.stringify({
            repoInput: input.repoInput.trim(),
            prNumber: input.prNumber,
            branch: input.branch,
            priority: input.priority || (input.prNumber ? 'high' : 'normal'),
            scanMode: input.scanMode || 'smart_delta',
            customGuidelines: settings.customReviewGuidelines || undefined,
            learnedRules: getApplicableRulesPayload(input.repoInput.trim()),
            recommendationDecisions: getApplicableDecisionsPayload(input.repoInput.trim()),
            brain: getBrainPayload(),
            model: settings.defaultModel,
            thinkingLevel: settings.thinkingLevel,
            enabledRuleIds,
            scoringWeights: settings.scoringWeights,
            enableTwoPassVerification: settings.enableTwoPassVerification !== false,
            minConfidenceThreshold: settings.minConfidenceThreshold ?? 0.65,
          }),
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok || !json.data?.jobId) {
          const errMsg = json.error || 'Failed to enqueue GitHub repository review.';
          pushToast({ type: 'error', title: 'GitHub Analysis Failed', description: errMsg });
          return { ok: false, error: errMsg };
        }

        const jobId = String(json.data.jobId);
        upsertQueueJob({
          id: jobId,
          repository: input.repoInput.trim(),
          prNumber: input.prNumber ?? 0,
          prTitle: input.prNumber
            ? `PR #${input.prNumber} (${input.repoInput.trim()})`
            : `Branch ${input.branch || 'default'} (${input.repoInput.trim()})`,
          priority: input.priority || (input.prNumber ? 'high' : 'normal'),
          status: json.data.status || 'queued',
          stage: 'queued',
          stageMessage:
            json.data.position > 0
              ? `Queued (#${json.data.position} in line, max 2 concurrent PRs)`
              : 'Starting GitHub diff review',
          queuePosition: json.data.position,
          estimatedWaitMs: json.data.estimatedWaitMs,
          createdAt: new Date().toISOString(),
        });
        void refreshQueueSnapshot();

        const finishedJob = await waitForQueuedJob(jobId);
        if (finishedJob.status === 'cancelled' || finishedJob.status === 'superseded') {
          return { ok: false, jobId, error: finishedJob.stageMessage || `Review ${finishedJob.status}` };
        }
        if (finishedJob.status === 'failed' || !finishedJob.result) {
          const errMsg = finishedJob.error || 'Failed to analyze GitHub repository.';
          pushToast({ type: 'error', title: 'GitHub Analysis Failed', description: errMsg });
          return { ok: false, jobId, error: errMsg };
        }

        const data = finishedJob.result;
        upsertQueueJob({ ...finishedJob, resultPrId: data.prId });
        const now = new Date().toISOString();
        const repoId = `gh-${data.repoMeta.owner}-${data.repoMeta.name}`.replace(/[^a-zA-Z0-9_-]/g, '-');
        const isRepoBranchAudit = data.targetType === 'repo_branch' || !input.prNumber;
        const targetFindings = Array.isArray(data.findings) ? (data.findings) : [];

        if (isRepoBranchAudit) {
          const auditBranch =
            input.branch?.trim() || data.sourceBranch || data.repoMeta.defaultBranch || 'main';
          const auditKey = getBranchHealthKey(data.repoMeta.fullName, auditBranch);
          const openBaselineCount = targetFindings.filter((f) => f.status === 'open').length;

          setRepositories((prev) => {
            const exists = prev.some(
              (r) => r.id === repoId || r.fullName.toLowerCase() === data.repoMeta.fullName.toLowerCase(),
            );
            if (exists) {
              return prev.map((r) =>
                r.id === repoId || r.fullName.toLowerCase() === data.repoMeta.fullName.toLowerCase()
                  ? {
                      ...r,
                      qualityScore: data.qualityScore,
                      findingCount: openBaselineCount,
                      lastReviewAt: now,
                    }
                  : r,
              );
            }
            const newRepo = {
              id: repoId,
              name: data.repoMeta.name,
              fullName: data.repoMeta.fullName,
              language: data.repoMeta.language || 'Code',
              defaultBranch: data.repoMeta.defaultBranch || 'main',
              status: 'connected',
              prCount: 0,
              findingCount: openBaselineCount,
              qualityScore: data.qualityScore,
              autoReview: false,
              rulesProfile: 'strict',
              lastReviewAt: now,
            };
            return [newRepo, ...prev];
          });

          const auditRecord = {
            auditKey,
            repoFullName: data.repoMeta.fullName,
            repoName: data.repoMeta.name,
            branchName: auditBranch,
            headSha: data.headSha,
            title: data.title,
            qualityScore: data.qualityScore,
            healthGrade: getHealthGrade(data.qualityScore, true),
            summary: data.summary,
            findings: targetFindings,
            files: Array.isArray(data.files) ? data.files : [],
            checks: Array.isArray(data.checks) ? data.checks : [],
            repoHealth: data.repoHealth,
            dependencyIssues: data.dependencyIssues,
            prioritizedRoadmap: data.prioritizedRoadmap,
            walkthrough: data.walkthrough,
            aiStatus: data.aiStatus === 'degraded' ? 'degraded' : 'completed',
            aiError: data.aiError || null,
            modelUsed: data.modelUsed || settings.defaultModel,
            reviewDurationSec: Number(data.reviewDurationSec ?? 0),
            secondPassApplied: Boolean(data.secondPassApplied),
            filteredLowConfidenceCount: Number(data.filteredLowConfidenceCount ?? 0),
            memoryTelemetry: data.memoryTelemetry,
            prRiskProfile: data.prRiskProfile,
            customPolicyActive: Boolean(data.customPolicyActive),
            recommendationDecisions: Array.isArray(data.recommendationDecisions)
              ? data.recommendationDecisions
              : undefined,
            brainInsights: data.brainInsights,
            analyzedAt: now,
            githubUrl: data.githubUrl,
          };

          setRepoAudits((prev) => ({ ...prev, [auditKey]: auditRecord }));
          mergeIncomingDecisions(data.recommendationDecisions);
          ingestScanBrainInsights(data.brainInsights);

          recordBranchHealth({
            repoFullName: data.repoMeta.fullName,
            branchName: auditBranch,
            qualityScore: data.qualityScore,
            prFindings: targetFindings,
            lastReviewPrId: undefined,
            dependencyIssuesCount: Array.isArray(data.dependencyIssues) ? data.dependencyIssues.length : 0,
          });

          appendAuditLog(
            'GITHUB_REPO_ANALYZED',
            'Repository',
            data.repoMeta.fullName,
            `Branch health audit on ${auditBranch}: ${data.qualityScore}/100 with ${openBaselineCount} baseline finding(s).`,
          );

          void refreshAiHealth();

          pushToast({
            type: data.aiStatus === 'completed' ? 'success' : 'warning',
            title: `Repo Health Audit Complete (${data.qualityScore}/100)`,
            description: `Audited ${auditRecord.files.length} file(s) on ${data.repoMeta.fullName}@${auditBranch} with ${openBaselineCount} baseline finding(s).`,
          });

          return { ok: true, auditKey, targetType: 'repo_branch', jobId };
        }

        // PR review path: never overwrites Repository health/branch snapshots
        setRepositories((prev) => {
          const exists = prev.some(
            (r) => r.id === repoId || r.fullName.toLowerCase() === data.repoMeta.fullName.toLowerCase(),
          );
          if (exists) {
            return prev;
          }
          const newRepo = {
            id: repoId,
            name: data.repoMeta.name,
            fullName: data.repoMeta.fullName,
            language: data.repoMeta.language || 'Code',
            defaultBranch: data.repoMeta.defaultBranch || 'main',
            status: 'connected',
            prCount: 1,
            findingCount: 0,
            qualityScore: 0,
            autoReview: false,
            rulesProfile: 'strict',
            lastReviewAt: now,
          };
          return [newRepo, ...prev];
        });

        const totalAdditions = (data.files).reduce((s, f) => s + f.additions, 0);
        const totalDeletions = (data.files).reduce((s, f) => s + f.deletions, 0);
        const fetchedCommits =
          Array.isArray(data.commits) && data.commits.length > 0
            ? data.commits
            : [
                {
                  sha: data.headSha ? String(data.headSha).slice(0, 7) : 'HEAD',
                  message: data.title,
                  author: data.authorName || data.repoMeta.owner,
                  timestamp: now,
                },
              ];

        const newPr = {
          id: data.prId,
          prNumber: data.prNumber,
          title: data.title,
          repoId,
          repoName: data.repoMeta.name,
          repoFullName: data.repoMeta.fullName,
          authorName: data.authorName || data.repoMeta.owner,
          authorInitials: String(data.authorName || data.repoMeta.owner).slice(0, 2).toUpperCase(),
          sourceBranch: data.sourceBranch,
          targetBranch: data.targetBranch,
          filesChanged: data.files.length,
          additions: totalAdditions,
          deletions: totalDeletions,
          commitsCount: fetchedCommits.length,
          qualityScore: data.qualityScore,
          reviewStatus: 'ai_reviewed',
          outcome: 'open',
          reviewDurationSec: data.reviewDurationSec,
          summary: data.summary,
          createdAt: now,
          updatedAt: now,
          githubUrl: data.githubUrl,
          headSha: data.headSha,
          lastReviewedHeadSha: data.headSha,
          contextFilesCount: Number(data.contextFilesCount ?? 0),
          repoConfigsDetected: Array.isArray(data.repoConfigsDetected) ? data.repoConfigsDetected : [],
          ciSignalsCount: Number(data.ciSignalsCount ?? 0),
          secondPassApplied: Boolean(data.secondPassApplied),
          filteredLowConfidenceCount: Number(data.filteredLowConfidenceCount ?? 0),
          walkthrough: data.walkthrough,
          suggestedTests: data.suggestedTests,
          dependencyIssues: data.dependencyIssues,
          repoHealth: data.repoHealth,
          prioritizedRoadmap: data.prioritizedRoadmap,
          prRiskProfile: data.prRiskProfile,
          incrementalSummary: data.incrementalSummary,
          verifiedFixedFindings: data.verifiedFixedFindings,
          customPolicyActive: Boolean(data.customPolicyActive),
          memoryTelemetry: data.memoryTelemetry,
          memoryCapsule: data.memoryCapsule,
          brainInsights: data.brainInsights,
          files: data.files,
          commits: fetchedCommits,
          checks: data.checks,
        };

        setPullRequests((prev) => [newPr, ...prev.filter((p) => p.id !== newPr.id)]);
        setFindings((prev) => [...targetFindings, ...prev.filter((f) => f.prId !== newPr.id)]);
        mergeIncomingDecisions(data.recommendationDecisions);
        ingestScanBrainInsights(data.brainInsights);

        const historyEntry = {
          id: `rh-gh-${data.prNumber}-${Date.now()}`,
          prId: newPr.id,
          prNumber: data.prNumber,
          prTitle: newPr.title,
          repoId,
          repoName: data.repoMeta.fullName,
          qualityScore: data.qualityScore,
          outcome: 'open',
          reviewDurationSec: data.reviewDurationSec,
          reviewerName: `Gemini (${data.modelUsed})`,
          issuesFound: targetFindings.length,
          improved: data.qualityScore >= settings.qualityScoreThreshold,
          scoreAlgorithmVersion: data.algorithmVersion || SCORE_ALGORITHM_VERSION,
          reviewedAt: now,
        };
        setReviewHistory((prev) => [historyEntry, ...prev]);

        appendAuditLog(
          'GITHUB_PR_ANALYZED',
          'PullRequest',
          newPr.id,
          `Reviewed PR #${data.prNumber} on ${data.repoMeta.fullName} (${data.qualityScore}/100, ${targetFindings.length} finding(s)).`,
        );

        const existingRepo = repositories.find(
          (r) => r.id === repoId || r.fullName.toLowerCase() === data.repoMeta.fullName.toLowerCase(),
        );
        const repoRecord = existingRepo ?? {
          id: repoId,
          name: data.repoMeta.name,
          fullName: data.repoMeta.fullName,
          language: data.repoMeta.language || 'Code',
          defaultBranch: data.repoMeta.defaultBranch || 'main',
          status: 'connected',
          prCount: 1,
          findingCount: 0,
          qualityScore: 0,
          autoReview: false,
          rulesProfile: 'strict',
          lastReviewAt: now,
        };

        void persistReviewToFirestore(newPr, targetFindings, historyEntry, repoRecord);
        void maybeDispatchCriticalAlert(newPr, targetFindings);
        void refreshAiHealth();

        pushToast({
          type: data.aiStatus === 'completed' ? 'success' : 'warning',
          title: `PR #${data.prNumber} Review Complete (${data.qualityScore}/100)`,
          description: `Analyzed ${data.files.length} file(s) from ${data.repoMeta.fullName} and detected ${targetFindings.length} finding(s).`,
        });

        return { ok: true, prId: newPr.id, targetType: 'pull_request', jobId };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'GitHub analysis failed.';
        pushToast({ type: 'error', title: 'GitHub Analysis Error', description: msg });
        return { ok: false, error: msg };
      }
    },
    [
      repositories,
      settings,
      buildGitHubHeaders,
      getApplicableRulesPayload,
      getApplicableDecisionsPayload,
      getBrainPayload,
      ingestScanBrainInsights,
      mergeIncomingDecisions,
      upsertQueueJob,
      refreshQueueSnapshot,
      waitForQueuedJob,
      recordBranchHealth,
      appendAuditLog,
      persistReviewToFirestore,
      maybeDispatchCriticalAlert,
      refreshAiHealth,
      pushToast,
    ],
  );

  const enqueueBatchGitHubReviews = useCallback(
    async (targets) => {
      if (targets.length === 0) return { queued: 0, completed: 0, failed: 0 };
      setQueueDrawerOpen(true);
      pushToast({
        type: 'info',
        title: `Queued ${targets.length} PR review(s)`,
        description: 'Processing up to 2 PR reviews at a time to protect GitHub & Gemini limits.',
      });
      const results = await Promise.all(
        targets.map((t) =>
          analyzeGitHubTarget({
            repoInput: t.repoInput,
            prNumber: t.prNumber,
            branch: t.branch,
            priority: 'normal',
          }),
        ),
      );
      const completed = results.filter((r) => r.ok).length;
      return {
        queued: targets.length,
        completed,
        failed: results.length - completed,
      };
    },
    [analyzeGitHubTarget, pushToast],
  );

  const syncOpenGitHubPulls = useCallback(
    async (repoFullNames, opts) => {
      const silent = Boolean(opts?.silent);
      if (syncInFlightRef.current) {
        return { ok: true, count: 0, addedCount: 0 };
      }

      const targetRepos = (
        repoFullNames && repoFullNames.length > 0
          ? repoFullNames
          : repositories.filter((r) => r.fullName.includes('/')).map((r) => r.fullName)
      ).slice(0, 25);

      if (targetRepos.length === 0) {
        return {
          ok: false,
          count: 0,
          addedCount: 0,
          error: 'Import or connect a GitHub repository first to sync pull requests.',
        };
      }

      syncInFlightRef.current = true;
      lastAutoSyncTriggerAtRef.current = Date.now();
      setSyncingGitHubPulls(true);
      try {
        const res = await apiFetch('/api/v1/github/sync-pulls', {
          method: 'POST',
          headers: buildGitHubHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'include',
          body: JSON.stringify({ repos: targetRepos }),
        });
        const json = await safeReadJson(res);
        setSyncingGitHubPulls(false);
        syncInFlightRef.current = false;
        if (!res.ok || !json.ok) {
          const msg = json.error || 'Unable to sync pull requests from GitHub.';
          if (!silent) {
            pushToast({ type: 'error', title: 'PR Sync Failed', description: msg });
          }
          return { ok: false, count: 0, addedCount: 0, error: msg };
        }

        const syncedList = (json.data?.pulls || []);
        const succeededReposList = Array.isArray(json.data?.succeededRepos)
          ? json.data.succeededRepos
          : targetRepos;
        const succeededRepoSet = new Set(succeededReposList.map((r) => r.toLowerCase()));

        const countsByRepo = new Map();
        for (const item of syncedList) {
          const key = item.repoFullName.toLowerCase();
          countsByRepo.set(key, (countsByRepo.get(key) || 0) + 1);
        }

        let addedCount = 0;
        const syncedPrIds = new Set();

        // IMPORTANT: Syncing open PRs only fetches metadata with reviewStatus: 'needs_review' & qualityScore: 0.
        // Never trigger automatic AI reviews on synced PRs.
        setPullRequests((prev) => {
          const existingById = new Map(prev.map((p) => [p.id, p]));
          const next = [...prev];

          for (const item of syncedList) {
            const repoId = `gh-${item.repoOwner}-${item.repoName}`.replace(/[^a-zA-Z0-9_-]/g, '-');
            const prId = `gh-pr-${repoId}-${item.number}`;
            syncedPrIds.add(prId);
            const existing = existingById.get(prId);
            if (!existing) {
              addedCount += 1;
              const syncedPr = {
                id: prId,
                prNumber: item.number,
                title: item.title,
                repoId,
                repoName: item.repoName,
                repoFullName: item.repoFullName,
                authorName: item.author || item.repoOwner,
                authorInitials: String(item.author || item.repoOwner).slice(0, 2).toUpperCase(),
                sourceBranch: item.sourceBranch || 'feature',
                targetBranch: item.targetBranch || 'main',
                headSha: item.headSha,
                filesChanged: 0,
                additions: 0,
                deletions: 0,
                commitsCount: 1,
                qualityScore: 0,
                reviewStatus: 'needs_review',
                outcome: 'open',
                reviewDurationSec: 0,
                summary:
                  'Live open Pull Request synced from GitHub. Click Analyze PR to run static checks + AI review.',
                createdAt: item.updatedAt,
                updatedAt: item.updatedAt,
                githubUrl: item.htmlUrl,
                files: [],
                commits: [],
                checks: [],
              };
              existingById.set(prId, syncedPr);
              next.push(syncedPr);
            } else {
              const idx = next.findIndex((p) => p.id === prId);
              if (idx !== -1) {
                next[idx] = {
                  ...existing,
                  title: item.title || existing.title,
                  sourceBranch: item.sourceBranch || existing.sourceBranch,
                  targetBranch: item.targetBranch || existing.targetBranch,
                  headSha: item.headSha || existing.headSha,
                  updatedAt: item.updatedAt || existing.updatedAt,
                  outcome: existing.outcome === 'closed' ? 'open' : existing.outcome,
                };
              }
            }
          }

          // Mark previously open synced GitHub PRs as closed if the repo succeeded and they're no longer open
          for (let i = 0; i < next.length; i++) {
            const pr = next[i];
            if (
              pr.id.startsWith('gh-pr-') &&
              pr.outcome === 'open' &&
              succeededRepoSet.has((pr.repoFullName || '').toLowerCase()) &&
              !syncedPrIds.has(pr.id)
            ) {
              next[i] = { ...pr, outcome: 'closed' };
            }
          }

          return next.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        });

        setRepositories((prev) =>
          prev.map((r) => {
            const key = r.fullName.toLowerCase();
            if (!succeededRepoSet.has(key)) return r;
            return { ...r, prCount: countsByRepo.get(key) ?? 0 };
          }),
        );

        const syncedAtIso = json.data?.syncedAt || new Date().toISOString();
        setLastPrSyncAt(syncedAtIso);

        if (silent) {
          if (addedCount > 0) {
            setNotifications((prev) => [
              {
                id: `notif-sync-${Date.now()}`,
                title: `${addedCount} New GitHub Pull Request${addedCount === 1 ? '' : 's'} Synced`,
                message: `Detected ${addedCount} new open PR(s) waiting for manual review.`,
                severity: 'info',
                read: false,
                createdAt: syncedAtIso,
                linkPage: 'pull-requests',
              },
              ...prev.slice(0, 29),
            ]);
          }
        } else {
          pushToast({
            type: 'success',
            title: `Synced ${syncedList.length} open GitHub PR(s)`,
            description:
              syncedList.length > 0
                ? `Checked ${targetRepos.length} repository(ies). Click Analyze PR on any row to audit its live diff.`
                : `No open pull requests found across ${targetRepos.length} connected repository(ies).`,
          });
        }

        return { ok: true, count: syncedList.length, addedCount };
      } catch (err) {
        setSyncingGitHubPulls(false);
        syncInFlightRef.current = false;
        const msg = err instanceof Error ? err.message : 'Unable to reach GitHub PR sync endpoint.';
        if (!silent) {
          pushToast({ type: 'error', title: 'PR Sync Error', description: msg });
        }
        return { ok: false, count: 0, addedCount: 0, error: msg };
      }
    },
    [repositories, buildGitHubHeaders, pushToast],
  );

  // Automatic silent open-PR sync once GitHub repositories are loaded (never runs auto-review)
  const githubRepoCountForAutoSync = useMemo(
    () => repositories.filter((r) => r.fullName.includes('/')).length,
    [repositories],
  );

  useEffect(() => {
    if (!githubStatus.connected) {
      initialAutoSyncedUserRef.current = null;
      return;
    }
    if (githubRepoCountForAutoSync === 0) return;
    const loginKey = githubStatus.user?.login || 'connected';
    if (initialAutoSyncedUserRef.current === loginKey) return;
    initialAutoSyncedUserRef.current = loginKey;
    void syncOpenGitHubPulls(undefined, { silent: true });
  }, [githubStatus.connected, githubStatus.user?.login, githubRepoCountForAutoSync, syncOpenGitHubPulls]);

  // Periodic 90s open-PR sync while tab is visible + staleness refresh (>60s) on tab restore
  useEffect(() => {
    if (!githubStatus.connected || githubRepoCountForAutoSync === 0) return;

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncOpenGitHubPulls(undefined, { silent: true });
      }
    }, 90_000);

    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastAutoSyncTriggerAtRef.current > 60_000
      ) {
        void syncOpenGitHubPulls(undefined, { silent: true });
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [githubStatus.connected, githubRepoCountForAutoSync, syncOpenGitHubPulls]);

  const fetchGitHubRepoRefs = useCallback(
    async (repoInput, branch) => {
      try {
        const qs = new URLSearchParams({ repo: repoInput.trim() });
        if (branch?.trim()) qs.set('branch', branch.trim());
        const res = await apiFetch(`/api/v1/github/repo-refs?${qs.toString()}`, {
          headers: buildGitHubHeaders(),
          credentials: 'include',
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok) {
          return {
            ok: false,
            branches: [],
            commits: [],
            error: json.error || 'Unable to load branches and commits.',
          };
        }
        return {
          ok: true,
          branches: json.data.branches || [],
          commits: json.data.commits || [],
        };
      } catch (err) {
        return {
          ok: false,
          branches: [],
          commits: [],
          error: err instanceof Error ? err.message : 'Unable to reach server.',
        };
      }
    },
    [buildGitHubHeaders],
  );

  const fetchGitHubRepoTree = useCallback(
    async (repoInput, ref) => {
      try {
        const qs = new URLSearchParams({ repo: repoInput.trim() });
        if (ref?.trim()) qs.set('ref', ref.trim());
        const res = await apiFetch(`/api/v1/github/repo-tree?${qs.toString()}`, {
          headers: buildGitHubHeaders(),
          credentials: 'include',
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok) {
          return {
            ok: false,
            ref: ref || 'main',
            branches: [],
            truncated: false,
            entries: [],
            error: json.error || 'Unable to load repository file tree.',
          };
        }
        return {
          ok: true,
          ref: json.data.ref || ref || 'main',
          defaultBranch: json.data.repo?.defaultBranch,
          htmlUrl: json.data.repo?.htmlUrl,
          branches: json.data.branches || [],
          truncated: Boolean(json.data.truncated),
          entries: json.data.entries || [],
        };
      } catch (err) {
        return {
          ok: false,
          ref: ref || 'main',
          branches: [],
          truncated: false,
          entries: [],
          error: err instanceof Error ? err.message : 'Unable to reach server.',
        };
      }
    },
    [buildGitHubHeaders],
  );

  const fetchGitHubRepoFile = useCallback(
    async (repoInput, path, ref) => {
      try {
        const qs = new URLSearchParams({
          repo: repoInput.trim(),
          path: path.trim(),
          ref: ref.trim(),
        });
        const res = await apiFetch(`/api/v1/github/repo-file?${qs.toString()}`, {
          headers: buildGitHubHeaders(),
          credentials: 'include',
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok) {
          return {
            ok: false,
            error: json.error || 'Unable to fetch repository file.',
          };
        }
        return {
          ok: true,
          file: json.data,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to reach server.',
        };
      }
    },
    [buildGitHubHeaders],
  );

  const analyzeGitHubRepoFile = useCallback(
    async (input) => {
      const enabledRuleIds = settings.rules.filter((r) => r.enabled).map((r) => r.id);
      try {
        const res = await apiFetch('/api/v1/github/analyze-file', {
          method: 'POST',
          headers: buildGitHubHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'include',
          body: JSON.stringify({
            repoInput: input.repoInput.trim(),
            ref: input.ref.trim(),
            path: input.path.trim(),
            includeAi: input.includeAi ?? true,
            model: settings.defaultModel,
            thinkingLevel: settings.thinkingLevel,
            enabledRuleIds,
            customGuidelines: input.customGuidelines?.trim() || undefined,
            brain: getBrainPayload(),
            startLine: input.startLine,
            endLine: input.endLine,
            focusMode: input.focusMode,
          }),
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok) {
          return {
            ok: false,
            error: json.error || 'Unable to analyze repository file.',
          };
        }
        ingestScanBrainInsights(json.data.brainInsights);
        const rawScore = json.data.qualityScore;
        const normalizedScore =
          typeof rawScore === 'number'
            ? rawScore
            : typeof rawScore?.score === 'number'
              ? rawScore.score
              : 100;
        return {
          ok: true,
          qualityScore: normalizedScore,
          summary: json.data.summary,
          usedAi: json.data.usedAi,
          modelUsed: json.data.modelUsed,
          aiNotice: json.data.aiNotice ?? null,
          checks: json.data.checks || [],
          findings: json.data.findings || [],
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to reach server.',
        };
      }
    },
    [buildGitHubHeaders, getBrainPayload, ingestScanBrainInsights, settings.defaultModel, settings.rules, settings.thinkingLevel],
  );

  const analyzeGitHubCompare = useCallback(
    async (input) => {
      const enabledRuleIds = settings.rules.filter((r) => r.enabled).map((r) => r.id);
      try {
        const res = await apiFetch('/api/v1/github/compare-analyze', {
          method: 'POST',
          headers: buildGitHubHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'include',
          body: JSON.stringify({
            repoInput: input.repoInput.trim(),
            base: input.base?.trim() || undefined,
            head: input.head?.trim() || undefined,
            commitSha: input.commitSha?.trim() || undefined,
            customGuidelines: settings.customReviewGuidelines || undefined,
            learnedRules: getApplicableRulesPayload(input.repoInput.trim()),
            recommendationDecisions: getApplicableDecisionsPayload(input.repoInput.trim()),
            brain: getBrainPayload(),
            model: settings.defaultModel,
            thinkingLevel: settings.thinkingLevel,
            enabledRuleIds,
            scoringWeights: settings.scoringWeights,
            enableTwoPassVerification: settings.enableTwoPassVerification !== false,
            minConfidenceThreshold: settings.minConfidenceThreshold ?? 0.65,
          }),
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok) {
          const errMsg = json.error || 'Diff comparison analysis failed.';
          pushToast({ type: 'error', title: 'Diff Analysis Failed', description: errMsg });
          return { ok: false, error: errMsg };
        }

        const data = json.data;
        const now = new Date().toISOString();
        const repoId = `gh-${data.repoMeta.owner}-${data.repoMeta.name}`.replace(/[^a-zA-Z0-9_-]/g, '-');

        const repoRecord = {
          id: repoId,
          name: data.repoMeta.name,
          fullName: data.repoMeta.fullName,
          language: data.repoMeta.language || 'Code',
          defaultBranch: data.repoMeta.defaultBranch || 'main',
          status: 'connected',
          prCount: 1,
          findingCount: 0,
          qualityScore: 0,
          autoReview: false,
          rulesProfile: 'strict',
          lastReviewAt: now,
        };

        setRepositories((prev) => {
          const exists = prev.some(
            (r) => r.id === repoId || r.fullName.toLowerCase() === data.repoMeta.fullName.toLowerCase(),
          );
          if (exists) {
            return prev;
          }
          return [repoRecord, ...prev];
        });

        const totalAdditions = (data.files).reduce((s, f) => s + f.additions, 0);
        const totalDeletions = (data.files).reduce((s, f) => s + f.deletions, 0);

        const newPr = {
          id: data.prId,
          prNumber: data.prNumber,
          title: data.title,
          repoId,
          repoName: data.repoMeta.name,
          repoFullName: data.repoMeta.fullName,
          authorName: data.authorName || data.repoMeta.owner,
          authorInitials: String(data.authorName || data.repoMeta.owner).slice(0, 2).toUpperCase(),
          sourceBranch: data.sourceBranch,
          targetBranch: data.targetBranch,
          filesChanged: data.files.length,
          additions: totalAdditions,
          deletions: totalDeletions,
          commitsCount: 1,
          qualityScore: data.qualityScore,
          reviewStatus: 'ai_reviewed',
          outcome: 'open',
          reviewDurationSec: data.reviewDurationSec,
          summary: data.summary,
          createdAt: now,
          updatedAt: now,
          githubUrl: data.githubUrl,
          headSha: data.headSha,
          lastReviewedHeadSha: data.headSha,
          secondPassApplied: Boolean(data.secondPassApplied),
          filteredLowConfidenceCount: Number(data.filteredLowConfidenceCount ?? 0),
          walkthrough: data.walkthrough,
          suggestedTests: data.suggestedTests,
          dependencyIssues: data.dependencyIssues,
          repoHealth: data.repoHealth,
          prioritizedRoadmap: data.prioritizedRoadmap,
          prRiskProfile: data.prRiskProfile,
          incrementalSummary: data.incrementalSummary,
          verifiedFixedFindings: data.verifiedFixedFindings,
          customPolicyActive: Boolean(data.customPolicyActive),
          memoryTelemetry: data.memoryTelemetry,
          brainInsights: data.brainInsights,
          files: data.files,
          commits: [
            {
              sha: input.commitSha ? input.commitSha.slice(0, 7) : `${data.sourceBranch}`,
              message: data.title,
              author: data.authorName || data.repoMeta.owner,
              timestamp: now,
            },
          ],
          checks: data.checks,
        };

        setPullRequests((prev) => [newPr, ...prev.filter((p) => p.id !== newPr.id)]);
        setFindings((prev) => [...data.findings, ...prev.filter((f) => f.prId !== newPr.id)]);
        mergeIncomingDecisions(data.recommendationDecisions);
        ingestScanBrainInsights(data.brainInsights);

        const historyEntry = {
          id: `rh-cmp-${data.prNumber}-${Date.now()}`,
          prId: newPr.id,
          prNumber: data.prNumber,
          prTitle: newPr.title,
          repoId,
          repoName: data.repoMeta.fullName,
          qualityScore: data.qualityScore,
          outcome: 'open',
          reviewDurationSec: data.reviewDurationSec,
          reviewerName: `Gemini (${data.modelUsed})`,
          issuesFound: data.findings.length,
          improved: data.qualityScore >= settings.qualityScoreThreshold,
          scoreAlgorithmVersion: data.algorithmVersion || SCORE_ALGORITHM_VERSION,
          reviewedAt: now,
        };
        setReviewHistory((prev) => [historyEntry, ...prev]);

        appendAuditLog(
          'GITHUB_DIFF_COMPARED',
          'Repository',
          data.repoMeta.fullName,
          `Analyzed diff (${data.title}) with score ${data.qualityScore}/100 and ${data.findings.length} finding(s).`,
        );

        void persistReviewToFirestore(newPr, data.findings, historyEntry, repoRecord);
        void maybeDispatchCriticalAlert(newPr, data.findings);
        void refreshAiHealth();

        pushToast({
          type: data.aiStatus === 'completed' ? 'success' : 'warning',
          title: `Diff Review Complete (${data.qualityScore}/100)`,
          description: `Analyzed ${data.files.length} changed file(s) with ${data.findings.length} finding(s).`,
        });

        return { ok: true, prId: newPr.id };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to analyze diff comparison.';
        pushToast({ type: 'error', title: 'Diff Analysis Error', description: msg });
        return { ok: false, error: msg };
      }
    },
    [
      settings,
      buildGitHubHeaders,
      getApplicableRulesPayload,
      getApplicableDecisionsPayload,
      getBrainPayload,
      ingestScanBrainInsights,
      mergeIncomingDecisions,
      appendAuditLog,
      persistReviewToFirestore,
      maybeDispatchCriticalAlert,
      refreshAiHealth,
      pushToast,
    ],
  );

  const postReviewToGitHub = useCallback(
    async ({ prId, event, includeInlineComments, useGitHubSuggestions }) => {
      const pr = pullRequests.find((p) => p.id === prId);
      if (!pr) return { ok: false, error: 'Pull request not found.' };
      if (!pr.repoFullName.includes('/')) {
        return { ok: false, error: 'This review is not linked to a GitHub owner/repo.' };
      }
      const prFindings = findings.filter((f) => f.prId === prId && f.status === 'open');
      const emitSuggestions = useGitHubSuggestions ?? (settings.useGitHubCommitSuggestions !== false);
      try {
        const res = await apiFetch('/api/v1/github/post-review', {
          method: 'POST',
          headers: buildGitHubHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'include',
          body: JSON.stringify({
            repoFullName: pr.repoFullName,
            prNumber: pr.prNumber,
            event,
            qualityScore: pr.qualityScore,
            summary: pr.summary || `Automated review completed with score ${pr.qualityScore}/100.`,
            includeInlineComments,
            useGitHubSuggestions: emitSuggestions,
            findings: prFindings.map((f) => {
              const reviewerNotesBlock =
                f.notes && f.notes.length > 0
                  ? `\n\n**Reviewer Notes:**\n${f.notes
                      .map((n) => `- **${n.authorName}:** ${n.content}`)
                      .join('\n')}`
                  : '';
              return {
                severity: f.severity,
                category: f.category,
                title: f.title,
                description: `${f.description}${reviewerNotesBlock}`,
                filePath: f.filePath,
                lineNumber: f.lineNumber,
                suggestedFixAfter: f.suggestedFixAfter,
              };
            }),
          }),
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok) {
          const msg = json.error || 'Failed to post review to GitHub.';
          pushToast({ type: 'error', title: 'GitHub Post Failed', description: msg });
          return { ok: false, error: msg };
        }
        appendAuditLog(
          'GITHUB_REVIEW_POSTED',
          'PullRequest',
          pr.id,
          `Posted ${event} review to ${pr.repoFullName}#${pr.prNumber} (${json.data?.inlinePosted ?? 0} inline comments, suggestions=${emitSuggestions}).`,
        );
        pushToast({
          type: 'success',
          title: `Review Posted to GitHub (#${pr.prNumber})`,
          description: `Submitted as ${event} with ${json.data?.inlinePosted ?? 0} inline comment(s).`,
        });
        return {
          ok: true,
          htmlUrl: json.data?.htmlUrl,
          inlinePosted: json.data?.inlinePosted ?? 0,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach server.';
        pushToast({ type: 'error', title: 'GitHub Post Error', description: msg });
        return { ok: false, error: msg };
      }
    },
    [pullRequests, findings, settings.useGitHubCommitSuggestions, buildGitHubHeaders, appendAuditLog, pushToast],
  );

  const publishMergeGateToGitHub = useCallback(
    async (prId) => {
      const pr = pullRequests.find((p) => p.id === prId);
      if (!pr) return { ok: false, error: 'Pull request not found.' };
      if (!pr.repoFullName.includes('/')) {
        return { ok: false, error: 'Merge Gate sync requires a linked GitHub repository.' };
      }
      if (!pr.headSha) {
        const msg = 'Re-analyze this GitHub PR first to capture its head commit SHA for GitHub status checks.';
        pushToast({ type: 'warning', title: 'Commit SHA Needed', description: msg });
        return { ok: false, error: msg };
      }

      const prFindings = findings.filter((f) => f.prId === prId);
      const gate = evaluateMergeGate(pr, prFindings, settings);
      const isPassed = gate.status === 'passed';
      const state = isPassed ? 'success' : 'failure';
      const description = isPassed
        ? `Merge Gate Passed · ${gate.summary}`.slice(0, 140)
        : `Merge Gate Blocked · ${gate.reasons[0] || `Score ${pr.qualityScore}/100`}`.slice(0, 140);

      try {
        const res = await apiFetch('/api/v1/github/merge-gate', {
          method: 'POST',
          headers: buildGitHubHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'include',
          body: JSON.stringify({
            repoFullName: pr.repoFullName,
            sha: pr.headSha,
            state,
            description,
            targetUrl: pr.githubUrl || undefined,
          }),
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok) {
          const msg = json.error || 'Failed to publish GitHub commit status.';
          pushToast({ type: 'error', title: 'Merge Gate Sync Failed', description: msg });
          return { ok: false, error: msg };
        }
        const now = new Date().toISOString();
        setPullRequests((prev) =>
          prev.map((p) => (p.id === prId ? { ...p, mergeGatePublishedAt: now } : p)),
        );
        appendAuditLog(
          'GITHUB_MERGE_GATE_PUBLISHED',
          'PullRequest',
          pr.id,
          `Published ${state.toUpperCase()} status check on ${pr.repoFullName}@${pr.headSha.slice(0, 7)}.`,
        );
        pushToast({
          type: isPassed ? 'success' : 'warning',
          title: `GitHub Check Published (${isPassed ? 'Passed' : 'Blocked'})`,
          description,
        });
        return { ok: true, state };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach GitHub merge gate API.';
        pushToast({ type: 'error', title: 'Merge Gate Error', description: msg });
        return { ok: false, error: msg };
      }
    },
    [pullRequests, findings, settings, buildGitHubHeaders, appendAuditLog, pushToast],
  );

  const runIncrementalPrReview = useCallback(
    async (prId) => {
      const pr = pullRequests.find((p) => p.id === prId);
      if (!pr) return { ok: false, error: 'Pull request not found.' };
      if (!pr.repoFullName.includes('/')) {
        return { ok: false, error: 'Incremental re-review is available for linked GitHub pull requests.' };
      }

      const enabledRuleIds = settings.rules.filter((r) => r.enabled).map((r) => r.id);
      try {
        const res = await apiFetch('/api/v1/github/incremental-review', {
          method: 'POST',
          headers: buildGitHubHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'include',
          body: JSON.stringify({
            repoFullName: pr.repoFullName,
            prNumber: pr.prNumber,
            previousHeadSha: pr.lastReviewedHeadSha || pr.headSha,
            customGuidelines: settings.customReviewGuidelines || undefined,
            learnedRules: getApplicableRulesPayload(pr.repoFullName),
            recommendationDecisions: getApplicableDecisionsPayload(pr.repoFullName),
            brain: getBrainPayload(),
            model: settings.defaultModel,
            thinkingLevel: settings.thinkingLevel,
            enabledRuleIds,
            scoringWeights: settings.scoringWeights,
            enableTwoPassVerification: settings.enableTwoPassVerification !== false,
            minConfidenceThreshold: settings.minConfidenceThreshold ?? 0.65,
          }),
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok) {
          const msg = json.error || 'Incremental re-review failed.';
          pushToast({ type: 'error', title: 'Incremental Review Failed', description: msg });
          return { ok: false, error: msg };
        }

        const data = json.data;
        if (!data.hasNewCommits) {
          pushToast({
            type: 'info',
            title: 'Already Up to Date',
            description: data.message || 'No new commits have been pushed since the last review.',
          });
          return { ok: true, hasNewCommits: false, autoResolvedCount: 0, newlyAddedCount: 0 };
        }

        const existingPrFindings = findings.filter((f) => f.prId === prId);
        const reconciled = reconcileIncrementalFindings(
          existingPrFindings,
          Array.isArray(data.newFindings) ? data.newFindings : [],
          Array.isArray(data.touchedFiles) ? data.touchedFiles : [],
        );

        const recalculated = calculateQualityScore(reconciled.merged, settings.scoringWeights);
        const updatedRoadmap = buildPrioritizedRoadmap(reconciled.merged);
        const now = new Date().toISOString();

        setFindings((prev) => [
          ...reconciled.merged,
          ...prev.filter((f) => f.prId !== prId),
        ]);
        mergeIncomingDecisions(data.recommendationDecisions);
        ingestScanBrainInsights(data.brainInsights);

        setPullRequests((prev) =>
          prev.map((p) =>
            p.id === prId
              ? {
                  ...p,
                  headSha: data.currentHeadSha || p.headSha,
                  lastReviewedHeadSha: data.currentHeadSha || p.lastReviewedHeadSha,
                  qualityScore: recalculated.score,
                  prioritizedRoadmap: updatedRoadmap,
                  summary: data.summary || p.summary,
                  updatedAt: now,
                  commitsCount: p.commitsCount + Number(data.commitsAdded ?? 0),
                  commits: Array.isArray(data.newCommits)
                    ? [...data.newCommits, ...p.commits].slice(0, 30)
                    : p.commits,
                  secondPassApplied: Boolean(data.secondPassApplied ?? p.secondPassApplied),
                  brainInsights: data.brainInsights ?? p.brainInsights,
                  dependencyIssues:
                    Array.isArray(data.dependencyIssues) && data.dependencyIssues.length > 0
                      ? data.dependencyIssues
                      : p.dependencyIssues,
                }
              : p,
          ),
        );

        appendAuditLog(
          'PR_INCREMENTAL_REREVIEWED',
          'PullRequest',
          pr.id,
          `Reviewed ${data.commitsAdded ?? 1} new commit(s): auto-resolved ${reconciled.autoResolvedCount} finding(s), added ${reconciled.newlyAddedCount}, score ${recalculated.score}/100.`,
        );

        pushToast({
          type: 'success',
          title: `Incremental Review Complete (${recalculated.score}/100)`,
          description: `Auto-resolved ${reconciled.autoResolvedCount} fixed finding(s) and detected ${reconciled.newlyAddedCount} new issue(s).`,
        });

        return {
          ok: true,
          hasNewCommits: true,
          autoResolvedCount: reconciled.autoResolvedCount,
          newlyAddedCount: reconciled.newlyAddedCount,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to run incremental review.';
        pushToast({ type: 'error', title: 'Incremental Review Error', description: msg });
        return { ok: false, error: msg };
      }
    },
    [
      pullRequests,
      findings,
      settings,
      buildGitHubHeaders,
      getApplicableRulesPayload,
      getApplicableDecisionsPayload,
      getBrainPayload,
      ingestScanBrainInsights,
      mergeIncomingDecisions,
      appendAuditLog,
      pushToast,
    ],
  );

  const generateMissingTestsForPr = useCallback(
    async (prId) => {
      const pr = pullRequests.find((p) => p.id === prId);
      if (!pr) return { ok: false, error: 'Pull request not found.' };
      const combinedDiff = pr.files
        .map((f) => `--- ${f.path}\n${f.patch || ''}`)
        .join('\n\n')
        .slice(0, 38_000);
      if (!combinedDiff.trim()) {
        const msg = 'No file diff content is loaded for this PR yet. Re-analyze the PR first.';
        pushToast({ type: 'warning', title: 'Diff Required', description: msg });
        return { ok: false, error: msg };
      }

      try {
        const res = await apiFetch('/api/v1/reviews/generate-tests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prNumber: pr.prNumber,
            prTitle: pr.title,
            repoName: pr.repoFullName || pr.repoName,
            codeOrDiff: combinedDiff,
            model: settings.defaultModel,
          }),
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok) {
          const msg = json.error || 'Could not generate unit tests.';
          pushToast({ type: 'error', title: 'Test Generation Failed', description: msg });
          return { ok: false, error: msg };
        }
        const tests = Array.isArray(json.data?.tests) ? json.data.tests : [];
        setPullRequests((prev) =>
          prev.map((p) => (p.id === prId ? { ...p, suggestedTests: tests } : p)),
        );
        pushToast({
          type: 'success',
          title: `Generated ${tests.length} Unit Test Suite(s)`,
          description: 'Review and copy the suggested tests in the Walkthrough & Tests tab.',
        });
        return { ok: true, count: tests.length };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach test generator.';
        pushToast({ type: 'error', title: 'Test Generation Error', description: msg });
        return { ok: false, error: msg };
      }
    },
    [pullRequests, settings.defaultModel, pushToast],
  );

  const updateRepoScanSchedule = useCallback(
    async (repoId, repoFullName, branch, cadence) => {
      const cleanBranch = branch.trim() || 'main';
      const nextRunAt = computeNextScheduledRun(cadence, Date.now());

      setRepositories((prev) =>
        prev.map((r) =>
          r.id === repoId
            ? {
                ...r,
                scanCadence: cadence,
                scheduledBranch: cleanBranch,
                nextScheduledScanAt: nextRunAt ?? undefined,
              }
            : r,
        ),
      );

      try {
        const res = await apiFetch('/api/v1/schedules', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ repoFullName, branch: cleanBranch, cadence }),
        });
        const json = await safeReadJson(res);
        if (res.ok && json.ok && Array.isArray(json.data?.schedules)) {
          setScheduledScans(json.data.schedules);
        }
      } catch {
        const id = `${repoFullName.toLowerCase()}::${cleanBranch.toLowerCase()}`;
        setScheduledScans((prev) => {
          const filtered = prev.filter((s) => s.id !== id);
          if (cadence === 'off') return filtered;
          return [
            ...filtered,
            {
              id,
              repoFullName,
              branch: cleanBranch,
              cadence,
              enabled: true,
              lastRunAt: null,
              nextRunAt,
            },
          ];
        });
      }

      appendAuditLog(
        'BRANCH_SCHEDULE_UPDATED',
        'Repository',
        repoFullName,
        cadence === 'off'
          ? `Disabled scheduled scans on ${repoFullName}@${cleanBranch}.`
          : `Scheduled ${cadence} health scans on ${repoFullName}@${cleanBranch}.`,
      );
      pushToast({
        type: 'success',
        title: cadence === 'off' ? 'Scheduled Scan Disabled' : `Scheduled ${cadence} Branch Scan`,
        description:
          cadence === 'off'
            ? `Stopped recurring scans for ${repoFullName} (${cleanBranch}).`
            : `${repoFullName} (${cleanBranch}) will track recurring branch health.`,
      });
    },
    [appendAuditLog, pushToast],
  );

  const runDueScheduledScans = useCallback(
    async (forceAllEnabled = true) => {
      const nowMs = Date.now();
      const targets = scheduledScans.filter((s) => {
        if (!s.enabled || s.cadence === 'off') return false;
        if (forceAllEnabled) return true;
        if (!s.nextRunAt) return true;
        return new Date(s.nextRunAt).getTime() <= nowMs;
      });
      if (targets.length === 0) {
        pushToast({
          type: 'info',
          title: 'No Scheduled Scans Enabled',
          description: 'Configure a daily or weekly branch scan schedule on any repository first.',
        });
        return { scanned: 0, failed: 0 };
      }

      let scanned = 0;
      let failed = 0;
      for (const item of targets.slice(0, 5)) {
        const res = await analyzeGitHubTarget({
          repoInput: item.repoFullName,
          branch: item.branch,
        });
        if (res.ok) {
          scanned += 1;
          const runMs = Date.now();
          const nowIso = new Date(runMs).toISOString();
          const nextIso = computeNextScheduledRun(item.cadence, runMs);
          setScheduledScans((prev) =>
            prev.map((s) =>
              s.id === item.id ? { ...s, lastRunAt: nowIso, nextRunAt: nextIso } : s,
            ),
          );
          setRepositories((prev) =>
            prev.map((r) =>
              r.fullName.toLowerCase() === item.repoFullName.toLowerCase()
                ? { ...r, lastScheduledScanAt: nowIso, nextScheduledScanAt: nextIso ?? undefined }
                : r,
            ),
          );
        } else {
          failed += 1;
        }
      }

      pushToast({
        type: failed === 0 ? 'success' : 'warning',
        title: `Scheduled Health Scan Complete`,
        description: `Scanned ${scanned} branch(es)${failed > 0 ? ` · ${failed} failed` : ''}.`,
      });
      return { scanned, failed };
    },
    [scheduledScans, analyzeGitHubTarget, pushToast],
  );

  const sendPrSlackAlert = useCallback(
    async (prId) => {
      const pr = pullRequests.find((p) => p.id === prId);
      if (!pr) return { ok: false, error: 'Pull request not found.' };
      if (!settings.slackWebhookUrl.trim()) {
        const msg = 'Configure a Slack/Webhook URL in Settings -> Notifications first.';
        pushToast({ type: 'warning', title: 'Webhook Not Configured', description: msg });
        return { ok: false, error: msg };
      }
      const openPrFindings = findings.filter((f) => f.prId === prId && f.status === 'open');
      const criticalCount = openPrFindings.filter((f) => f.severity === 'critical').length;
      const highCount = openPrFindings.filter((f) => f.severity === 'high').length;
      try {
        const res = await apiFetch('/api/v1/alerts/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            webhookUrl: settings.slackWebhookUrl.trim(),
            repoName: pr.repoFullName || pr.repoName,
            prNumber: pr.prNumber,
            prTitle: pr.title,
            qualityScore: pr.qualityScore,
            criticalCount,
            highCount,
            summary: pr.summary || `Quality score ${pr.qualityScore}/100 with ${openPrFindings.length} open finding(s).`,
            prUrl: pr.githubUrl || undefined,
          }),
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok) {
          const msg = json.error || 'Webhook delivery failed.';
          pushToast({ type: 'error', title: 'Alert Delivery Failed', description: msg });
          return { ok: false, error: msg };
        }
        pushToast({
          type: 'success',
          title: 'Alert Sent to Webhook',
          description: `Dispatched audit summary for #${pr.prNumber} to your configured Slack/webhook endpoint.`,
        });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to send webhook alert.';
        pushToast({ type: 'error', title: 'Alert Error', description: msg });
        return { ok: false, error: msg };
      }
    },
    [pullRequests, findings, settings.slackWebhookUrl, pushToast],
  );

  const addBrainTechnology = useCallback(
    (input) => {
      const now = new Date().toISOString();
      const name = input.name.trim().slice(0, 80);
      const slug = slugifyBrainTechName(name) || `stack-${Date.now().toString(36)}`;
      const tech = {
        id: sanitizeFirestoreId(`tech-${slug}-${Math.random().toString(36).slice(2, 6)}`),
        slug,
        name,
        description: input.description.trim().slice(0, 400),
        isBuiltIn: false,
        filePatterns: input.filePatterns.map((p) => p.trim()).filter(Boolean).slice(0, 30),
        detectionKeywords: input.detectionKeywords.map((k) => k.trim()).filter(Boolean).slice(0, 40),
        enabled: true,
        createdAt: now,
        updatedAt: now,
      };
      setBrainTechnologies((prev) => [...prev, tech]);

      if (firebaseUser && cloudSynced) {
        void setDoc(doc(db, `orgs/${ORG_ID}/brainTechnologies`, tech.id), {
          slug: tech.slug,
          name: tech.name,
          description: tech.description,
          iconKey: 'custom',
          filePatterns: tech.filePatterns,
          detectionKeywords: tech.detectionKeywords,
          isCore: tech.isBuiltIn,
          enabled: tech.enabled,
          ownerId: firebaseUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => {
          try {
            handleFirestoreError(err, OperationType.WRITE, `orgs/${ORG_ID}/brainTechnologies/${tech.id}`);
          } catch {
            // Keep local state
          }
        });
      }

      appendAuditLog('BRAIN_TECH_ADDED', 'BrainTechnology', tech.id, `Added custom technology memory: ${tech.name}`);
      pushToast({
        type: 'success',
        title: `${tech.name} Added to Brain`,
        description: 'Teach rules for this technology so future repo scans automatically apply them.',
      });
      return tech;
    },
    [firebaseUser, cloudSynced, appendAuditLog, pushToast],
  );

  const updateBrainTechnology = useCallback(
    (techId, patch) => {
      const now = new Date().toISOString();
      setBrainTechnologies((prev) =>
        prev.map((t) =>
          t.id === techId
            ? {
                ...t,
                ...(patch.name !== undefined ? { name: patch.name.trim().slice(0, 80) } : {}),
                ...(patch.description !== undefined ? { description: patch.description.trim().slice(0, 400) } : {}),
                ...(patch.filePatterns !== undefined
                  ? { filePatterns: patch.filePatterns.map((p) => p.trim()).filter(Boolean).slice(0, 30) }
                  : {}),
                ...(patch.detectionKeywords !== undefined
                  ? { detectionKeywords: patch.detectionKeywords.map((k) => k.trim()).filter(Boolean).slice(0, 40) }
                  : {}),
                ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
                updatedAt: now,
              }
            : t,
        ),
      );

      if (firebaseUser && cloudSynced) {
        const safeId = sanitizeFirestoreId(techId);
        const firestorePatch = { updatedAt: serverTimestamp() };
        if (patch.name !== undefined) firestorePatch.name = patch.name.trim().slice(0, 80);
        if (patch.description !== undefined) firestorePatch.description = patch.description.trim().slice(0, 400);
        if (patch.filePatterns !== undefined) {
          firestorePatch.filePatterns = patch.filePatterns.map((p) => p.trim()).filter(Boolean).slice(0, 30);
        }
        if (patch.detectionKeywords !== undefined) {
          firestorePatch.detectionKeywords = patch.detectionKeywords.map((k) => k.trim()).filter(Boolean).slice(0, 40);
        }
        if (patch.enabled !== undefined) firestorePatch.enabled = patch.enabled;
        void updateDoc(doc(db, `orgs/${ORG_ID}/brainTechnologies`, safeId), firestorePatch).catch(() => {});
      }
    },
    [firebaseUser, cloudSynced],
  );

  const deleteBrainTechnology = useCallback(
    (techId) => {
      const target = brainTechnologies.find((t) => t.id === techId);
      if (!target || target.isBuiltIn) return;
      setBrainTechnologies((prev) => prev.filter((t) => t.id !== techId));
      setBrainRules((prev) => prev.filter((r) => r.technologyId !== techId));

      if (firebaseUser && cloudSynced) {
        const safeId = sanitizeFirestoreId(techId);
        void deleteDoc(doc(db, `orgs/${ORG_ID}/brainTechnologies`, safeId)).catch(() => {});
      }

      pushToast({
        type: 'info',
        title: `${target.name} Removed`,
        description: 'Custom technology memory and its rules were removed from Brain.',
      });
    },
    [brainTechnologies, firebaseUser, cloudSynced, pushToast],
  );

  const addBrainRule = useCallback(
    (input) => {
      const now = new Date().toISOString();
      const rule = {
        id: sanitizeFirestoreId(`brule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
        technologyId: sanitizeFirestoreId(input.technologyId),
        title: input.title.trim().slice(0, 160),
        instruction: input.instruction.trim().slice(0, 2000),
        priority: input.priority,
        targetLayers: input.targetLayers.map((l) => l.trim()).filter(Boolean).slice(0, 15),
        filePattern: input.filePattern.trim().slice(0, 240),
        badExample: input.badExample.trim().slice(0, 2000),
        goodExample: input.goodExample.trim().slice(0, 2000),
        enabled: true,
        source: input.source ?? 'manual',
        timesApplied: 0,
        createdAt: now,
        updatedAt: now,
      };
      setBrainRules((prev) => [rule, ...prev]);

      if (firebaseUser && cloudSynced) {
        void setDoc(doc(db, `orgs/${ORG_ID}/brainRules`, rule.id), {
          technologyId: rule.technologyId,
          title: rule.title,
          instruction: rule.instruction,
          priority: rule.priority,
          targetLayers: rule.targetLayers,
          filePattern: rule.filePattern,
          badExample: rule.badExample,
          goodExample: rule.goodExample,
          enabled: rule.enabled,
          source: rule.source,
          timesApplied: rule.timesApplied,
          ownerId: firebaseUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => {
          try {
            handleFirestoreError(err, OperationType.WRITE, `orgs/${ORG_ID}/brainRules/${rule.id}`);
          } catch {
            // Keep local state
          }
        });
      }

      const tech = brainTechnologies.find((t) => t.id === rule.technologyId);
      appendAuditLog(
        'BRAIN_RULE_ADDED',
        'BrainRule',
        rule.id,
        `Taught ${tech?.name || 'Technology'} Brain: ${rule.title}`,
      );
      pushToast({
        type: 'success',
        title: `Taught ${tech?.name || 'Technology'} Brain`,
        description: `"${rule.title}" is now active for matching files in future scans.`,
      });
      return rule;
    },
    [brainTechnologies, firebaseUser, cloudSynced, appendAuditLog, pushToast],
  );

  const updateBrainRule = useCallback(
    (ruleId, patch) => {
      const now = new Date().toISOString();
      setBrainRules((prev) =>
        prev.map((r) =>
          r.id === ruleId
            ? {
                ...r,
                ...(patch.technologyId !== undefined ? { technologyId: sanitizeFirestoreId(patch.technologyId) } : {}),
                ...(patch.title !== undefined ? { title: patch.title.trim().slice(0, 160) } : {}),
                ...(patch.instruction !== undefined ? { instruction: patch.instruction.trim().slice(0, 2000) } : {}),
                ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
                ...(patch.targetLayers !== undefined
                  ? { targetLayers: patch.targetLayers.map((l) => l.trim()).filter(Boolean).slice(0, 15) }
                  : {}),
                ...(patch.filePattern !== undefined ? { filePattern: patch.filePattern.trim().slice(0, 240) } : {}),
                ...(patch.badExample !== undefined ? { badExample: patch.badExample.trim().slice(0, 2000) } : {}),
                ...(patch.goodExample !== undefined ? { goodExample: patch.goodExample.trim().slice(0, 2000) } : {}),
                ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
                updatedAt: now,
              }
            : r,
        ),
      );

      if (firebaseUser && cloudSynced) {
        const safeId = sanitizeFirestoreId(ruleId);
        const firestorePatch = { updatedAt: serverTimestamp() };
        if (patch.technologyId !== undefined) firestorePatch.technologyId = sanitizeFirestoreId(patch.technologyId);
        if (patch.title !== undefined) firestorePatch.title = patch.title.trim().slice(0, 160);
        if (patch.instruction !== undefined) firestorePatch.instruction = patch.instruction.trim().slice(0, 2000);
        if (patch.priority !== undefined) firestorePatch.priority = patch.priority;
        if (patch.targetLayers !== undefined) {
          firestorePatch.targetLayers = patch.targetLayers.map((l) => l.trim()).filter(Boolean).slice(0, 15);
        }
        if (patch.filePattern !== undefined) firestorePatch.filePattern = patch.filePattern.trim().slice(0, 240);
        if (patch.badExample !== undefined) firestorePatch.badExample = patch.badExample.trim().slice(0, 2000);
        if (patch.goodExample !== undefined) firestorePatch.goodExample = patch.goodExample.trim().slice(0, 2000);
        if (patch.enabled !== undefined) firestorePatch.enabled = patch.enabled;
        void updateDoc(doc(db, `orgs/${ORG_ID}/brainRules`, safeId), firestorePatch).catch(() => {});
      }
    },
    [firebaseUser, cloudSynced],
  );

  const deleteBrainRule = useCallback(
    (ruleId) => {
      setBrainRules((prev) => prev.filter((r) => r.id !== ruleId));
      if (firebaseUser && cloudSynced) {
        const safeId = sanitizeFirestoreId(ruleId);
        void deleteDoc(doc(db, `orgs/${ORG_ID}/brainRules`, safeId)).catch(() => {});
      }
      pushToast({
        type: 'info',
        title: 'Brain Rule Removed',
        description: 'Instruction removed from technology memory.',
      });
    },
    [firebaseUser, cloudSynced, pushToast],
  );

  const quickTeachBrainRule = useCallback(
    async (input) => {
      try {
        const res = await apiFetch('/api/v1/brain/quick-teach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            technologyName: input.technologyName,
            rawInstruction: input.rawInstruction,
            codeSnippet: input.codeSnippet || undefined,
            model: settings.defaultModel,
          }),
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json.ok || !json.data) {
          return { ok: false, error: json.error || 'Could not structure instruction.' };
        }
        return { ok: true, draft: json.data };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to reach Quick Teach service.',
        };
      }
    },
    [settings.defaultModel],
  );

  const acceptBrainTip = useCallback(
    (tipId, overrides) => {
      const tip = brainTips.find((t) => t.id === tipId);
      if (!tip) return null;

      const createdRule = addBrainRule({
        technologyId: tip.technologyId,
        title: overrides?.title ?? tip.title,
        instruction: overrides?.instruction ?? tip.suggestedInstruction,
        priority: overrides?.priority ?? tip.priority,
        targetLayers: overrides?.targetLayers ?? tip.targetLayers,
        filePattern: overrides?.filePattern ?? tip.filePattern ?? '',
        badExample: overrides?.badExample ?? tip.badExample ?? '',
        goodExample: overrides?.goodExample ?? tip.goodExample ?? '',
        source: 'scan_tip',
      });

      setBrainTips((prev) =>
        prev.map((t) => (t.id === tipId ? { ...t, status: 'accepted' } : t)),
      );
      if (firebaseUser && cloudSynced) {
        const safeId = sanitizeFirestoreId(tipId);
        void updateDoc(doc(db, `orgs/${ORG_ID}/brainTips`, safeId), {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      return createdRule;
    },
    [brainTips, addBrainRule, firebaseUser, cloudSynced],
  );

  const dismissBrainTip = useCallback(
    (tipId) => {
      setBrainTips((prev) =>
        prev.map((t) => (t.id === tipId ? { ...t, status: 'dismissed' } : t)),
      );
      if (firebaseUser && cloudSynced) {
        const safeId = sanitizeFirestoreId(tipId);
        void updateDoc(doc(db, `orgs/${ORG_ID}/brainTips`, safeId), {
          status: 'dismissed',
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    },
    [firebaseUser, cloudSynced],
  );

  const addLearnedRule = useCallback(
    (input, chatContext) => {
      const now = new Date().toISOString();
      const newRule = {
        id: `lr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: input.title.trim().slice(0, 140),
        instruction: input.instruction.trim().slice(0, 500),
        scope: input.scope,
        repoFullName: input.scope === 'repo' ? input.repoFullName?.trim() : undefined,
        category: input.category,
        enabled: true,
        sourceFindingTitle: input.sourceFindingTitle,
        createdAt: now,
        updatedAt: now,
      };
      setLearnedRules((prev) => [newRule, ...prev]);

      if (chatContext) {
        setPrChats((prev) => ({
          ...prev,
          [chatContext.prId]: (prev[chatContext.prId] || []).map((msg) =>
            msg.id === chatContext.messageId && msg.suggestedRule
              ? {
                  ...msg,
                  suggestedRule: {
                    ...msg.suggestedRule,
                    title: newRule.title,
                    instruction: newRule.instruction,
                    scopeSuggestion: newRule.scope,
                    repoFullName: newRule.repoFullName,
                    savedRuleId: newRule.id,
                  },
                }
              : msg,
          ),
        }));
      }

      appendAuditLog(
        'AI_RULE_LEARNED',
        'LearnedRule',
        newRule.id,
        `Saved ${newRule.scope === 'repo' ? `repo (${newRule.repoFullName})` : 'global'} rule: ${newRule.title}`,
      );
      pushToast({
        type: 'success',
        title: 'AI Memory Updated',
        description:
          newRule.scope === 'repo' && newRule.repoFullName
            ? `Saved rule for ${newRule.repoFullName}. Future reviews will apply your approach.`
            : 'Saved global rule across all repositories. Future reviews will apply your approach.',
      });
      return newRule;
    },
    [appendAuditLog, pushToast],
  );

  const updateLearnedRule = useCallback(
    (ruleId, patch) => {
      setLearnedRules((prev) =>
        prev.map((r) =>
          r.id === ruleId
            ? {
                ...r,
                ...patch,
                repoFullName:
                  (patch.scope ?? r.scope) === 'global'
                    ? undefined
                    : patch.repoFullName ?? r.repoFullName,
                updatedAt: new Date().toISOString(),
              }
            : r,
        ),
      );
      pushToast({ type: 'success', title: 'Learned rule updated' });
    },
    [pushToast],
  );

  const deleteLearnedRule = useCallback(
    (ruleId) => {
      setLearnedRules((prev) => prev.filter((r) => r.id !== ruleId));
      appendAuditLog('AI_RULE_DELETED', 'LearnedRule', ruleId, 'Removed learned AI rule from memory.');
      pushToast({ type: 'info', title: 'Learned rule removed from AI memory' });
    },
    [appendAuditLog, pushToast],
  );

  const updateRecommendationDecisionStatus = useCallback(
    (decisionId, status) => {
      const nowIso = new Date().toISOString();
      setRecommendationDecisions((prev) =>
        prev.map((d) => (d.id === decisionId ? { ...d, status, updatedAt: nowIso } : d)),
      );
      apiFetch(`/api/v1/memory/decisions/${encodeURIComponent(decisionId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      }).catch(() => {});
      appendAuditLog(
        'AI_DECISION_STATUS_UPDATED',
        'RecommendationDecision',
        decisionId,
        `Set recommendation decision status to ${status}.`,
      );
      pushToast({
        type: 'success',
        title:
          status === 'applied_by_dev'
            ? 'Marked Adopted by Developer'
            : status === 'rejected_false_positive'
              ? 'Marked Rejected (False Positive)'
              : 'Decision Status Updated',
        description: 'Future AI reviews across all models will respect this decision.',
      });
    },
    [appendAuditLog, pushToast],
  );

  const deleteRecommendationDecision = useCallback(
    (decisionId) => {
      setRecommendationDecisions((prev) => prev.filter((d) => d.id !== decisionId));
      apiFetch(`/api/v1/memory/decisions/${encodeURIComponent(decisionId)}`, {
        method: 'DELETE',
      }).catch(() => {});
      appendAuditLog(
        'AI_DECISION_DELETED',
        'RecommendationDecision',
        decisionId,
        'Removed recommendation decision from anti-contradiction ledger.',
      );
      pushToast({ type: 'info', title: 'Recommendation decision removed from memory' });
    },
    [appendAuditLog, pushToast],
  );

  const sendReviewCoachMessage = useCallback(
    async ({ prId, userMessage, targetFindingId }) => {
      const trimmed = userMessage.trim();
      if (!trimmed) return { ok: false, error: 'Enter a message first.' };

      const pr = pullRequests.find((p) => p.id === prId);
      if (!pr) return { ok: false, error: 'Pull request not found.' };

      const prFindings = findings.filter((f) => f.prId === prId);
      const focused = targetFindingId ? prFindings.find((f) => f.id === targetFindingId) : undefined;
      const now = new Date().toISOString();

      const userMsg = {
        id: `chat-u-${Date.now()}`,
        prId,
        role: 'user',
        content: trimmed,
        targetFindingId: focused?.id,
        targetFindingTitle: focused?.title,
        createdAt: now,
      };

      const prevHistory = prChats[prId] || [];
      setPrChats((prev) => ({
        ...prev,
        [prId]: [...(prev[prId] || []), userMsg],
      }));

      try {
        const res = await apiFetch('/api/v1/reviews/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prId: String(pr.id).slice(0, 128),
            prNumber: Math.max(1, Math.min(1_000_000, Math.round(pr.prNumber || 1))),
            prTitle: String(pr.title || 'Code Review').slice(0, 240),
            repoFullName: String(pr.repoFullName || pr.repoName || 'repository').slice(0, 200),
            sourceBranch: pr.sourceBranch ? String(pr.sourceBranch).slice(0, 120) : undefined,
            targetBranch: pr.targetBranch ? String(pr.targetBranch).slice(0, 120) : undefined,
            summary: pr.summary ? String(pr.summary).slice(0, 2400) : undefined,
            userMessage: trimmed.slice(0, 1950),
            targetFindingId: focused?.id ? String(focused.id).slice(0, 128) : undefined,
            findings: prFindings.slice(0, 30).map((f) => ({
              id: String(f.id).slice(0, 128),
              title: String(f.title || 'Finding').slice(0, 240),
              severity: String(f.severity || 'medium').slice(0, 30),
              category: String(f.category || 'architecture').slice(0, 40),
              status: String(f.status || 'open').slice(0, 30),
              filePath: String(f.filePath || 'unknown').slice(0, 300),
              lineNumber: Math.max(1, Math.min(1_000_000, Math.round(f.lineNumber || 1))),
              description: String(f.description || '').slice(0, 1550),
              suggestedFixBefore: f.suggestedFixBefore ? String(f.suggestedFixBefore).slice(0, 1450) : undefined,
              suggestedFixAfter: f.suggestedFixAfter ? String(f.suggestedFixAfter).slice(0, 1450) : undefined,
              codeComparison: f.codeComparison,
            })),
            history: prevHistory.slice(-10).map((m) => ({
              role: m.role,
              content: String(m.content || '').slice(0, 1450),
            })),
            learnedRules: getApplicableRulesPayload(pr.repoFullName || pr.repoName),
            model: settings.defaultModel,
          }),
        });

        const json = await safeReadJson(res);
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.error || 'AI Review Coach could not respond.');
        }

        const data = json.data;

        let dismissedFindingId;
        let dismissedFindingTitle;
        let scoreDelta;

        if (data.shouldDismissFinding && data.findingIdToDismiss) {
          const targetFinding = prFindings.find((f) => f.id === data.findingIdToDismiss);
          if (targetFinding && targetFinding.status === 'open') {
            const beforeScore = pr.qualityScore;
            const nextFindings = findings.map((f) =>
              f.id === targetFinding.id ? { ...f, status: 'false_positive' } : f,
            );
            const nextPrFindings = nextFindings.filter((f) => f.prId === prId);
            const recalculated = calculateQualityScore(nextPrFindings, settings.scoringWeights);
            const updatedRoadmap = buildPrioritizedRoadmap(nextPrFindings);

            setFindings(nextFindings);
            setPullRequests((prev) =>
              prev.map((p) =>
                p.id === prId
                  ? {
                      ...p,
                      qualityScore: recalculated.score,
                      prioritizedRoadmap: updatedRoadmap,
                      updatedAt: new Date().toISOString(),
                    }
                  : p,
              ),
            );

            if (firebaseUser && cloudSynced) {
              updateDoc(doc(db, `orgs/${ORG_ID}/findings`, sanitizeFirestoreId(targetFinding.id)), {
                status: 'false_positive',
                updatedAt: serverTimestamp(),
              }).catch(() => {});
              updateDoc(doc(db, `orgs/${ORG_ID}/pullRequests`, sanitizeFirestoreId(prId)), {
                qualityScore: Math.max(0, Math.min(100, Math.round(recalculated.score))),
                updatedAt: serverTimestamp(),
              }).catch(() => {});
            }

            dismissedFindingId = targetFinding.id;
            dismissedFindingTitle = targetFinding.title;
            scoreDelta = { before: beforeScore, after: recalculated.score };
            syncDecisionFromFindingAction(targetFinding, 'rejected_false_positive');

            appendAuditLog(
              'FINDING_DISMISSED_VIA_COACH',
              'ReviewFinding',
              targetFinding.id,
              `Dismissed "${targetFinding.title}" via AI Coach; score ${beforeScore} -> ${recalculated.score}.`,
            );
            pushToast({
              type: 'success',
              title: `Finding dismissed · Score ${beforeScore} → ${recalculated.score}`,
              description: 'Save the suggested rule in chat so future AI reviews follow your approach.',
            });
          }
        }

        const assistantMsg = {
          id: `chat-a-${Date.now()}`,
          prId,
          role: 'assistant',
          content: data.reply,
          targetFindingId: focused?.id,
          targetFindingTitle: focused?.title,
          dismissedFindingId,
          dismissedFindingTitle,
          scoreDelta,
          suggestedRule: data.suggestedRule
            ? {
                ...data.suggestedRule,
                repoFullName: pr.repoFullName || pr.repoName,
              }
            : null,
          createdAt: new Date().toISOString(),
        };

        setPrChats((prev) => ({
          ...prev,
          [prId]: [...(prev[prId] || []), assistantMsg],
        }));

        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach AI Review Coach.';
        const errMsg = {
          id: `chat-e-${Date.now()}`,
          prId,
          role: 'assistant',
          content: `I couldn't process that right now: ${msg}`,
          createdAt: new Date().toISOString(),
        };
        setPrChats((prev) => ({
          ...prev,
          [prId]: [...(prev[prId] || []), errMsg],
        }));
        pushToast({ type: 'error', title: 'AI Coach Error', description: msg });
        return { ok: false, error: msg };
      }
    },
    [
      pullRequests,
      findings,
      prChats,
      settings.defaultModel,
      settings.scoringWeights,
      getApplicableRulesPayload,
      syncDecisionFromFindingAction,
      firebaseUser,
      cloudSynced,
      appendAuditLog,
      pushToast,
    ],
  );

  const clearPrChat = useCallback((prId) => {
    setPrChats((prev) => {
      const next = { ...prev };
      delete next[prId];
      return next;
    });
  }, []);

  const markNotificationRead = useCallback((id) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const value = {
    activePage,
    selectedPrId,
    prDetailTab,
    setPrDetailTab,
    selectedDeveloperId,
    setSelectedDeveloperId,
    openDeveloperProfile,
    navigate,
    selectPrAndNavigate,
    globalSearch,
    setGlobalSearch,
    firebaseUser,
    authReady,
    githubStatusReady,
    workspaceHydrating,
    isAuthenticated: authIdentity.isAuthenticated,
    cloudSynced,
    currentRole,
    currentUserName: authIdentity.isAuthenticated ? authIdentity.displayName : currentUserName,
    currentUserEmail: firebaseUser?.email || 'vishal@techplatform.io',
    currentUserSubtitle: authIdentity.subtitle,
    currentUserInitials: authIdentity.isAuthenticated ? authIdentity.initials : currentUserInitials,
    signInWithGoogle,
    signOut,
    switchPreviewRole: setPreviewRole,
    repositories,
    pullRequests,
    findings,
    reviewHistory,
    teamMembers,
    integrations,
    settings,
    auditLogs,
    notifications,
    aiHealth,
    quotaStatus,
    reviewJobs,
    queueMetrics,
    queueDrawerOpen,
    setQueueDrawerOpen,
    refreshQueueSnapshot,
    cancelQueuedJob,
    enqueueBatchGitHubReviews,
    refreshAiHealth,
    githubStatus,
    refreshGitHubStatus,
    connectGitHubOAuth,
    disconnectGitHubOAuth,
    fetchMyGitHubRepos,
    fetchGitHubReposByUsername,
    importGitHubRepo,
    importManyGitHubRepos,
    syncingGitHubRepos,
    fetchGitHubRepoInfo,
    analyzeGitHubTarget,
    syncingGitHubPulls,
    lastPrSyncAt,
    syncOpenGitHubPulls,
    fetchGitHubRepoRefs,
    fetchGitHubRepoTree,
    fetchGitHubRepoFile,
    analyzeGitHubRepoFile,
    analyzeGitHubCompare,
    postReviewToGitHub,
    publishMergeGateToGitHub,
    runIncrementalPrReview,
    generateMissingTestsForPr,
    scheduledScans,
    updateRepoScanSchedule,
    runDueScheduledScans,
    sendPrSlackAlert,
    runLivePrAnalysis,
    updatePrOutcome,
    updateFindingStatus,
    bulkUpdateFindingStatus,
    addFindingNote,
    addInlineCodeNote,
    addRepository,
    updateRepository,
    disconnectRepository,
    inviteTeamMember,
    updateTeamMemberRole,
    toggleTeamMemberStatus,
    updateIntegration,
    saveSettings,
    resetSettings,
    markNotificationRead,
    markAllNotificationsRead,
    learnedRules,
    addLearnedRule,
    updateLearnedRule,
    deleteLearnedRule,
    recommendationDecisions,
    updateRecommendationDecisionStatus,
    deleteRecommendationDecision,
    branchHealthMap,
    getBranchHealth,
    repoAudits,
    getRepoAudit,
    selectedRepoAuditKey,
    openRepoAudit,
    closeRepoAudit,
    prChats,
    sendReviewCoachMessage,
    clearPrChat,
    brainTechnologies,
    brainRules,
    brainTips,
    addBrainTechnology,
    updateBrainTechnology,
    deleteBrainTechnology,
    addBrainRule,
    updateBrainRule,
    deleteBrainRule,
    quickTeachBrainRule,
    acceptBrainTip,
    dismissBrainTip,
    pushToast,
    dismissToast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
