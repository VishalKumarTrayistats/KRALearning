import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  ExternalLink,
  FileCode2,
  FolderGit2,
  GitBranch,
  Layers,
  Loader2,
  PackageSearch,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { healthGradeMeta } from '../../shared/reviewMemory';
import type { RepoAuditRecord, ReviewScanMode } from '../../shared/types';
import { useApp } from '../context/AppContext';
import { formatDuration, formatRelativeTime, isSafeHttpUrl, scoreColorClasses } from '../utils/formatters';
import { SeverityBadge } from './ui';

export const RepoHealthReportModal: React.FC = () => {
  const {
    selectedRepoAuditKey,
    repoAudits,
    closeRepoAudit,
    openRepoAudit,
    analyzeGitHubTarget,
  } = useApp();

  const audit: RepoAuditRecord | null = selectedRepoAuditKey
    ? repoAudits[selectedRepoAuditKey] ?? null
    : null;

  const [rescanningMode, setRescanningMode] = useState<ReviewScanMode | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'findings' | 'architecture'>('overview');

  useEffect(() => {
    if (!audit) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRepoAudit();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [audit, closeRepoAudit]);

  useEffect(() => {
    setActiveTab('overview');
  }, [selectedRepoAuditKey]);

  if (!audit) return null;

  const gradeInfo = healthGradeMeta(audit.healthGrade);
  const openFindings = audit.findings.filter((f) => f.status === 'open');
  const critCount = openFindings.filter((f) => f.severity === 'critical').length;
  const highCount = openFindings.filter((f) => f.severity === 'high').length;
  const depIssues = audit.dependencyIssues || [];
  const arch = audit.repoHealth;

  const handleRescan = async (scanMode: ReviewScanMode) => {
    setRescanningMode(scanMode);
    try {
      const res = await analyzeGitHubTarget({
        repoInput: audit.repoFullName,
        branch: audit.branchName,
        scanMode,
        priority: 'high',
      });
      if (res.ok && res.auditKey) {
        openRepoAudit(res.auditKey);
      }
    } finally {
      setRescanningMode(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="repo-health-modal-title"
      onClick={closeRepoAudit}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[90vh] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                <FolderGit2 className="w-3 h-3" />
                Repository Branch Health
              </span>
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded border ${gradeInfo.badgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${gradeInfo.dotClass}`} />
                {gradeInfo.label}
              </span>
              <span
                className={`px-2 py-0.5 rounded text-xs font-mono font-bold tabular-nums border ${scoreColorClasses(
                  audit.qualityScore,
                )}`}
              >
                {audit.qualityScore} / 100
              </span>
            </div>

            <h2
              id="repo-health-modal-title"
              className="text-base sm:text-lg font-bold text-slate-900 font-mono truncate"
            >
              {audit.repoFullName}
            </h2>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1 font-mono text-slate-700 font-medium">
                <GitBranch className="w-3.5 h-3.5 text-blue-600" />
                {audit.branchName}
              </span>
              {audit.headSha && (
                <span className="font-mono text-[11px] bg-white border border-slate-200 px-1.5 py-0.5 rounded text-slate-600">
                  {audit.headSha.slice(0, 7)}
                </span>
              )}
              <span>Scanned {formatRelativeTime(audit.analyzedAt)}</span>
              <span>Duration {formatDuration(audit.reviewDurationSec)}</span>
              <span className="inline-flex items-center gap-1 text-slate-600">
                <Cpu className="w-3 h-3" />
                {audit.modelUsed}
              </span>
              {audit.memoryTelemetry?.cacheHit && (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                  <Sparkles className="w-3 h-3" />
                  Smart Delta Replay (0 tokens)
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={rescanningMode !== null}
              onClick={() => void handleRescan('smart_delta')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
            >
              {rescanningMode === 'smart_delta' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Re-scan
            </button>
            <button
              type="button"
              disabled={rescanningMode !== null}
              onClick={() => void handleRescan('hard')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg disabled:opacity-50"
            >
              {rescanningMode === 'hard' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Deep Scan
            </button>
            {audit.githubUrl && isSafeHttpUrl(audit.githubUrl) && (
              <a
                href={audit.githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="View branch on GitHub"
                className="p-1.5 text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
            <button
              type="button"
              onClick={closeRepoAudit}
              aria-label="Close repository health report"
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-tabs */}
        <div
          role="tablist"
          aria-label="Repository health sections"
          className="px-6 border-b border-slate-200 flex items-center gap-6 bg-white shrink-0"
        >
          {(
            [
              { id: 'overview', label: 'Overview & Summary' },
              { id: 'findings', label: `Baseline Findings (${openFindings.length})` },
              { id: 'architecture', label: 'Architecture & Dependencies' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {audit.aiStatus === 'degraded' && audit.aiError && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">AI Quota / Upstream Notice (Deterministic Rules Still Active)</p>
                <p className="mt-0.5 text-amber-800">{audit.aiError}</p>
              </div>
            </div>
          )}

          {activeTab === 'overview' && (
            <div className="space-y-5">
              {/* KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <p className="text-[11px] font-medium text-slate-500">Branch Score</p>
                  <p className="text-xl font-bold text-slate-900 tabular-nums mt-1">
                    {audit.qualityScore} <span className="text-xs font-normal text-slate-400">/ 100</span>
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <p className="text-[11px] font-medium text-slate-500">Open Baseline Issues</p>
                  <p className="text-xl font-bold text-slate-900 tabular-nums mt-1">
                    {openFindings.length}
                    {critCount + highCount > 0 && (
                      <span className="text-xs font-semibold text-red-600 ml-1.5">
                        ({critCount + highCount} crit/high)
                      </span>
                    )}
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <p className="text-[11px] font-medium text-slate-500">Files Audited</p>
                  <p className="text-xl font-bold text-slate-900 tabular-nums mt-1">
                    {arch?.totalFilesScanned ?? audit.files.length}
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <p className="text-[11px] font-medium text-slate-500">Deps &amp; Secrets</p>
                  <p className="text-xl font-bold text-slate-900 tabular-nums mt-1">
                    {depIssues.length}
                  </p>
                </div>
              </div>

              {/* Executive Summary */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                  Executive Branch Summary
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                  {audit.summary}
                </p>
              </div>

              {/* Audited Source Files */}
              {audit.files.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <FileCode2 className="w-4 h-4 text-slate-600" />
                    Audited Repository Files ({audit.files.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {audit.files.map((file) => {
                      const fileIssues = openFindings.filter((f) => f.filePath === file.path).length;
                      return (
                        <div
                          key={file.path}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80 text-xs"
                        >
                          <span className="font-mono text-slate-800 truncate">{file.path}</span>
                          <span
                            className={`shrink-0 font-semibold tabular-nums ${
                              fileIssues > 0 ? 'text-red-600' : 'text-emerald-700'
                            }`}
                          >
                            {fileIssues > 0 ? `${fileIssues} issue${fileIssues === 1 ? '' : 's'}` : 'Clean'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Engineering Readiness Checklist */}
              {arch && (
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-slate-900">Repository Readiness Checklist</h3>
                    <span className="text-xs font-mono text-slate-500">
                      {arch.stackProfile} · {arch.folderPattern.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                    {[
                      { label: 'README', ok: arch.hasReadme },
                      { label: '.env.example', ok: arch.hasEnvExample },
                      { label: 'Automated Tests', ok: arch.hasTests },
                      { label: 'CI/CD Pipeline', ok: arch.hasCiCd },
                      { label: 'Docker / Infra', ok: arch.hasDockerOrInfra },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg border ${
                          item.ok
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        {item.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="font-medium truncate">{item.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'findings' && (
            <div className="space-y-3">
              {openFindings.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-900">No baseline findings detected</p>
                  <p className="text-xs text-slate-500 mt-1">
                    All checked source files on {audit.branchName} passed static and AI analysis.
                  </p>
                </div>
              ) : (
                openFindings.map((f) => (
                  <div
                    key={f.id}
                    className="border border-slate-200 rounded-xl p-4 space-y-2.5 bg-white"
                  >
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <SeverityBadge severity={f.severity} />
                          <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded capitalize">
                            {f.category.replace('_', ' ')}
                          </span>
                          <span className="text-[11px] font-medium text-slate-500">
                            {f.source === 'gemini' ? 'Gemini AI' : 'Deterministic Engine'} ·{' '}
                            {Math.round(f.confidence * 100)}%
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-900">{f.title}</h4>
                      </div>
                      <span className="font-mono text-xs text-slate-600 bg-slate-50 border border-slate-200 px-2 py-1 rounded shrink-0">
                        {f.filePath}:{f.lineNumber}
                      </span>
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed">{f.description}</p>
                    {f.whyItMatters && (
                      <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200/70 rounded-lg px-3 py-2">
                        <span className="font-semibold text-slate-800">Why it matters: </span>
                        {f.whyItMatters}
                      </p>
                    )}

                    {(f.suggestedFixBefore || f.suggestedFixAfter) && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1 text-xs font-mono">
                        {f.suggestedFixBefore && (
                          <div className="bg-red-50/70 border border-red-200 rounded-lg p-2.5 overflow-x-auto">
                            <span className="text-[10px] font-sans font-bold uppercase text-red-700 block mb-1">
                              Current Code
                            </span>
                            <pre className="text-[11px] text-red-950 whitespace-pre-wrap">{f.suggestedFixBefore}</pre>
                          </div>
                        )}
                        {f.suggestedFixAfter && (
                          <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-2.5 overflow-x-auto">
                            <span className="text-[10px] font-sans font-bold uppercase text-emerald-700 block mb-1">
                              Recommended Fix
                            </span>
                            <pre className="text-[11px] text-emerald-950 whitespace-pre-wrap">{f.suggestedFixAfter}</pre>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'architecture' && (
            <div className="space-y-4">
              {arch ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-blue-600" />
                      Structural Coupling &amp; Layers
                    </h4>
                    <p className="text-xs text-slate-600">
                      Detected layers:{' '}
                      <span className="font-mono text-slate-800">
                        {arch.detectedLayers.length > 0 ? arch.detectedLayers.join(', ') : 'Flat / single layer'}
                      </span>
                    </p>
                    <p className="text-xs text-slate-600 tabular-nums">
                      Circular dependencies: <span className="font-semibold text-slate-900">{arch.circularDependencies.length}</span> ·
                      Layer violations: <span className="font-semibold text-slate-900">{arch.layerViolations.length}</span> ·
                      God files: <span className="font-semibold text-slate-900">{arch.godFiles.length}</span>
                    </p>
                    {arch.godFiles.length > 0 && (
                      <ul className="text-xs font-mono text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 space-y-1">
                        {arch.godFiles.slice(0, 5).map((g) => (
                          <li key={g.path} className="truncate">
                            {g.path} ({g.lines ? `${g.lines} lines` : `${g.bytes ?? 0} bytes`})
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 text-amber-600" />
                      Blast Radius Hotspots
                    </h4>
                    {arch.blastRadius.length === 0 ? (
                      <p className="text-xs text-slate-500">No high-fan-in import bottlenecks flagged.</p>
                    ) : (
                      <ul className="space-y-1.5 text-xs">
                        {arch.blastRadius.slice(0, 5).map((b) => (
                          <li key={b.file} className="flex items-center justify-between gap-2">
                            <span className="font-mono text-slate-800 truncate">{b.file}</span>
                            <span className="font-semibold text-slate-600 tabular-nums shrink-0">
                              {b.dependentCount} dependents
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Architecture profile unavailable for this scan.</p>
              )}

              <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <PackageSearch className="w-4 h-4 text-slate-700" />
                  Dependency &amp; Secret Audit ({depIssues.length})
                </h4>
                {depIssues.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No vulnerable dependencies or hardcoded secrets flagged in package manifests.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {depIssues.map((dep) => (
                      <div key={dep.id} className="py-2.5 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-slate-900">
                            {dep.packageName}@{dep.currentVersion}
                          </span>
                          <SeverityBadge severity={dep.severity} />
                        </div>
                        <p className="text-slate-700">{dep.advisory}</p>
                        <p className="text-slate-500">Fix: {dep.recommendation}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-xs text-slate-500 shrink-0">
          <span>
            Repository &amp; branch health scores remain completely separate from pull request quality metrics.
          </span>
          <button
            type="button"
            onClick={closeRepoAudit}
            className="px-3 py-1.5 font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg shrink-0"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
