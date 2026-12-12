import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  GitBranch,
  Printer,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { resolveCodeComparison } from '../../shared/reviewAccuracy';
import { classifyCodeDoctorIssueNature } from '../../shared/reviewMemory';
import type { PullRequest, QualityCategoryScore, ReviewFinding } from '../../shared/types';
import { downloadMarkdownReport } from '../utils/reportExport';
import {
  ArchitecturePipelineBreadcrumb,
  detectFindingTechStacks,
  getSemanticSeverityEmoji,
  QualityScoreRingGauge,
  TechStackBadge,
  TrayistatsBrandLogo,
  VisualLoadComparisonMeter,
} from './TechBrandVisuals';

interface PrDeveloperReportModalProps {
  open: boolean;
  pr: PullRequest;
  findings: ReviewFinding[];
  breakdown: QualityCategoryScore[];
  onClose: () => void;
}

export const PrDeveloperReportModal: React.FC<PrDeveloperReportModalProps> = ({
  open,
  pr,
  findings,
  breakdown,
  onClose,
}) => {
  const [scopeFilter, setScopeFilter] = useState<'all_open' | 'critical_high' | 'all'>('all_open');
  const [showCurriculumIndex, setShowCurriculumIndex] = useState(true);

  useEffect(() => {
    if (!open) {
      document.body.classList.remove('formal-dossier-open');
      return;
    }
    document.body.classList.add('formal-dossier-open');
    return () => {
      document.body.classList.remove('formal-dossier-open');
    };
  }, [open]);

  const reportFindings = useMemo(() => {
    const sorted = [...findings].sort((a, b) => {
      const weight = (s: ReviewFinding['severity']) =>
        s === 'critical' ? 5 : s === 'high' ? 4 : s === 'medium' ? 3 : s === 'low' ? 2 : 1;
      return weight(b.severity) - weight(a.severity);
    });
    if (scopeFilter === 'critical_high') {
      return sorted.filter(
        (f) => f.status === 'open' && (f.severity === 'critical' || f.severity === 'high'),
      );
    }
    if (scopeFilter === 'all_open') {
      return sorted.filter((f) => f.status === 'open');
    }
    return sorted;
  }, [findings, scopeFilter]);

  const enrichedFindings = useMemo(
    () =>
      reportFindings.map((finding, index) => ({
        index: index + 1,
        finding,
        nature: classifyCodeDoctorIssueNature(finding),
        comparison: resolveCodeComparison(finding),
        stacks: detectFindingTechStacks(finding),
        severityMeta: getSemanticSeverityEmoji(finding.severity),
      })),
    [reportFindings],
  );

  const uniqueConcepts = useMemo(() => {
    const map = new Map<
      string,
      {
        concept: ReturnType<typeof resolveCodeComparison>['conceptToLearn'];
        relatedFindingNumbers: number[];
      }
    >();
    for (const item of enrichedFindings) {
      const key = item.comparison.conceptToLearn.topic;
      const existing = map.get(key);
      if (existing) {
        existing.relatedFindingNumbers.push(item.index);
      } else {
        map.set(key, {
          concept: item.comparison.conceptToLearn,
          relatedFindingNumbers: [item.index],
        });
      }
    }
    return Array.from(map.values());
  }, [enrichedFindings]);

  if (!open) return null;

  const openFindings = findings.filter((f) => f.status === 'open');
  const criticalCount = openFindings.filter((f) => f.severity === 'critical').length;
  const highCount = openFindings.filter((f) => f.severity === 'high').length;
  const mediumCount = openFindings.filter((f) => f.severity === 'medium').length;
  const lowCount = openFindings.filter(
    (f) => f.severity === 'low' || f.severity === 'informational',
  ).length;

  const docReferenceId = `TR-PR-${pr.prNumber}-${(pr.repoName || 'REPO')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8)}`;

  const handlePrintPdf = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const severityBadgeClass = (severity: ReviewFinding['severity']) => {
    switch (severity) {
      case 'critical':
        return 'bg-red-100 text-red-900 border-red-300';
      case 'high':
        return 'bg-amber-100 text-amber-950 border-amber-300';
      case 'medium':
        return 'bg-blue-50 text-blue-900 border-blue-200';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-300';
    }
  };

  const modalContent = (
    <div
      className="formal-dossier-overlay fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs overflow-y-auto p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="formal-pr-dossier-title"
      data-testid="pr-developer-report-modal"
    >
      {/* Interactive Preview Toolbar (Hidden in PDF / Print) */}
      <div className="formal-dossier-toolbar max-w-5xl mx-auto mb-4 bg-slate-900 text-white border border-slate-700 rounded-xl px-4 py-3 flex items-center justify-between gap-3 flex-wrap shadow-lg">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-300">
            <FileText className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-bold tracking-wide uppercase text-blue-300">
              Trayistats Code Reviewer · Formal PR Engineering Report &amp; PDF Preview
            </p>
            <p className="text-[11px] text-slate-300">
              Print-isolated A4 engineering dossier — strips all dashboard UI chrome
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div
            role="group"
            aria-label="Report finding scope"
            className="inline-flex rounded-lg bg-slate-800 border border-slate-700 p-0.5 text-[11px]"
          >
            <button
              type="button"
              onClick={() => setScopeFilter('all_open')}
              className={`px-2.5 py-1 rounded-md font-semibold ${
                scopeFilter === 'all_open'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Open Issues ({openFindings.length})
            </button>
            <button
              type="button"
              onClick={() => setScopeFilter('critical_high')}
              className={`px-2.5 py-1 rounded-md font-semibold ${
                scopeFilter === 'critical_high'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Critical &amp; High Only ({criticalCount + highCount})
            </button>
            <button
              type="button"
              onClick={() => setScopeFilter('all')}
              className={`px-2.5 py-1 rounded-md font-semibold ${
                scopeFilter === 'all'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              All ({findings.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowCurriculumIndex((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border ${
              showCurriculumIndex
                ? 'bg-slate-800 text-blue-300 border-blue-400/40'
                : 'bg-slate-800 text-slate-400 border-slate-700'
            }`}
          >
            {showCurriculumIndex ? '🎓 Curriculum: On' : '🎓 Curriculum: Off'}
          </button>

          <button
            type="button"
            onClick={() => downloadMarkdownReport(pr, reportFindings, breakdown)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600"
          >
            <Download className="w-3.5 h-3.5" />
            Download .md
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            data-testid="trigger-formal-pdf-print-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-xs"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save Formal PDF
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Formal PR Report Preview"
            data-testid="close-formal-pr-report-btn"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Formal A4 / Letter Engineering Dossier Sheet */}
      <article
        id="formal-pr-pdf-dossier"
        className="max-w-5xl mx-auto bg-white text-slate-900 border border-slate-300 shadow-2xl rounded-sm p-6 sm:p-10 space-y-7"
      >
        {/* 1. Formal Brand Masthead + Visual Quality Gauge & 6-Axis Scorecard */}
        <header className="border-b-2 border-slate-900 pb-5 space-y-4">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="space-y-2 min-w-0 flex-1">
              <div className="flex items-center gap-3 flex-wrap">
                <TrayistatsBrandLogo
                  size="md"
                  subtitle="Enterprise PR Engineering & Security Dossier"
                />
                <span className="text-[10.5px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">
                  REF: {docReferenceId}
                </span>
              </div>

              <h1
                id="formal-pr-dossier-title"
                className="text-xl sm:text-2xl font-bold text-slate-950 tracking-tight pt-1"
              >
                Pull Request #{pr.prNumber}: {pr.title}
              </h1>
            </div>

            {/* Visual Radial Score Gauge + Verdict Stamp */}
            <div className="flex items-center gap-3.5 border border-slate-300 rounded-lg px-4 py-2.5 bg-slate-50 shrink-0">
              <QualityScoreRingGauge score={pr.qualityScore} size={64} />
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Trayistats Quality Verdict
                </div>
                <div
                  className={`text-xs font-extrabold uppercase tracking-wide mt-0.5 ${
                    criticalCount > 0 || highCount > 0 ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {criticalCount > 0 || highCount > 0
                    ? '🛑 Action Required Before Merge'
                    : '🟢 Ready for Merge Review'}
                </div>
                <div className="text-[11px] font-mono text-slate-600 mt-1">
                  🚨 {criticalCount} Critical · ⚡ {highCount} High · 🛠️ {mediumCount} Med
                </div>
              </div>
            </div>
          </div>

          {/* Metadata Specification Grid + Visual 6-Axis Health Bars */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-xs">
            <div className="bg-slate-50 border border-slate-200 rounded px-3 py-2">
              <div className="text-[10px] font-semibold uppercase text-slate-500">
                🐙 GitHub Repository
              </div>
              <div className="font-mono font-bold text-slate-900 truncate mt-0.5">
                {pr.repoFullName}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded px-3 py-2">
              <div className="text-[10px] font-semibold uppercase text-slate-500">
                🌿 Live Branch Vector
              </div>
              <div className="font-mono font-semibold text-slate-800 truncate mt-0.5 inline-flex items-center gap-1">
                <GitBranch className="w-3 h-3 text-slate-500 shrink-0" />
                {pr.sourceBranch} → {pr.targetBranch}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded px-3 py-2">
              <div className="text-[10px] font-semibold uppercase text-slate-500">
                👨‍💻 Author &amp; Diff Scope
              </div>
              <div className="font-medium text-slate-900 truncate mt-0.5">
                {pr.authorName} ({pr.filesChanged} files, +{pr.additions}/-{pr.deletions})
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded px-3 py-2">
              <div className="text-[10px] font-semibold uppercase text-slate-500">
                📊 Open Severity Count
              </div>
              <div className="font-mono font-bold text-slate-900 mt-0.5">
                <span className="text-red-700">🚨 {criticalCount}C</span> ·{' '}
                <span className="text-amber-700">⚡ {highCount}H</span> ·{' '}
                <span className="text-blue-700">🛠️ {mediumCount}M</span> ·{' '}
                <span className="text-slate-600">📌 {lowCount}L</span>
              </div>
            </div>
          </div>

          {/* 6-Axis Mini Visual Health Bars */}
          {breakdown.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-1">
              {breakdown.map((axis) => {
                const pct = Math.max(0, Math.min(100, Math.round((axis.score / axis.maxScore) * 100)));
                return (
                  <div
                    key={axis.key}
                    className="bg-white border border-slate-200 rounded px-2.5 py-1.5 space-y-1"
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-bold text-slate-700 truncate">{axis.label}</span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {axis.score}/{axis.maxScore}
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          axis.tone === 'red'
                            ? 'bg-red-500'
                            : axis.tone === 'amber'
                              ? 'bg-amber-500'
                              : 'bg-emerald-600'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </header>

        {/* 2. Concise Developer Action Matrix (Quick Index Table) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              📋 Section 1 · Concise Developer Remediation &amp; Concept Index ({enrichedFindings.length}{' '}
              Finding{enrichedFindings.length === 1 ? '' : 's'})
            </h2>
            <span className="text-[11px] text-slate-500 font-mono">
              Strictly developer-actionable items
            </span>
          </div>

          {enrichedFindings.length === 0 ? (
            <div className="border border-slate-200 rounded p-4 text-xs text-slate-600 bg-slate-50">
              No findings match the selected filter scope.
            </div>
          ) : (
            <div className="border border-slate-300 rounded overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300 text-[10px] font-bold uppercase tracking-wider text-slate-700">
                    <th className="py-2 px-2.5 w-10">#</th>
                    <th className="py-2 px-2.5 w-28">Severity</th>
                    <th className="py-2 px-2.5">Issue, Stack &amp; Location</th>
                    <th className="py-2 px-2.5">🏆 Best Approach Verdict</th>
                    <th className="py-2 px-2.5">🎓 Concept to Learn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {enrichedFindings.map(({ index, finding, comparison, stacks, severityMeta }) => (
                    <tr key={finding.id} className="align-top">
                      <td className="py-2 px-2.5 font-mono font-bold text-slate-700">
                        #{index}
                      </td>
                      <td className="py-2 px-2.5">
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${severityBadgeClass(
                            finding.severity,
                          )}`}
                        >
                          <span>{severityMeta.emoji}</span>
                          <span>{finding.severity}</span>
                        </span>
                      </td>
                      <td className="py-2 px-2.5 space-y-1">
                        <div className="font-semibold text-slate-900">{finding.title}</div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {stacks.map((st) => (
                            <TechStackBadge key={st} stack={st} />
                          ))}
                          <span className="font-mono text-[11px] text-slate-500">
                            📄 {finding.filePath}:{finding.lineNumber}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-2.5">
                        <div className="font-semibold text-emerald-900">
                          {comparison.bestApproachVerdict.headline}
                        </div>
                        <div className="font-mono text-[10px] text-emerald-700">
                          {comparison.bestApproachVerdict.metricDelta}
                        </div>
                      </td>
                      <td className="py-2 px-2.5">
                        <div className="font-semibold text-blue-950">
                          {comparison.conceptToLearn.topic}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {comparison.conceptToLearn.domain}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* 3. Detailed Developer Code Comparison Dossiers */}
        <section className="space-y-5">
          <div className="border-b border-slate-300 pb-1.5 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              🔍 Section 2 · Old Code vs. New Code Comparative Specifications
            </h2>
            <span className="text-[11px] text-slate-500">
              Includes Code Diff, Merits &amp; Demerits, Winner Verdict, and Concept to Learn
            </span>
          </div>

          <div className="space-y-6">
            {enrichedFindings.map(({ index, finding, nature, comparison, stacks, severityMeta }) => {
              const oldCode =
                finding.suggestedFixBefore?.trim() ||
                '// Current implementation at flagged line requires refactoring';
              const newCode =
                finding.suggestedFixAfter?.trim() ||
                '// Apply recommended bounded pattern described below';

              return (
                <div
                  key={finding.id}
                  data-testid="formal-dossier-finding-card"
                  className="dossier-page-break-inside-avoid border-2 border-slate-300 rounded-md overflow-hidden bg-white"
                >
                  {/* Finding Header Bar */}
                  <div className="bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <span className="font-mono text-xs font-bold bg-white/15 px-2 py-0.5 rounded">
                        FINDING #{index}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${severityBadgeClass(
                          finding.severity,
                        )}`}
                      >
                        <span>{severityMeta.emoji}</span>
                        <span>{finding.severity}</span>
                      </span>
                      <span className="text-[11px] font-semibold text-slate-300">
                        [{nature.label}]
                      </span>
                      {stacks.map((st) => (
                        <TechStackBadge key={st} stack={st} />
                      ))}
                      <h3 className="text-sm font-bold text-white truncate">{finding.title}</h3>
                    </div>
                    <span className="font-mono text-xs text-blue-200 shrink-0">
                      📄 {finding.filePath}:{finding.lineNumber}
                    </span>
                  </div>

                  {/* Concise Problem Summary + Visual Architecture Layer Flow */}
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap text-xs text-slate-800 leading-relaxed">
                    <div className="flex-1 min-w-[240px]">
                      <span className="font-bold text-slate-950">🩺 Engineering Diagnosis: </span>
                      {finding.description}
                    </div>
                    <ArchitecturePipelineBreadcrumb finding={finding} />
                  </div>

                  {/* Block A: Side-by-Side Old Code vs. New Code */}
                  <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-300 border-b border-slate-300">
                    {/* Old Code */}
                    <div className="flex flex-col">
                      <div className="px-3.5 py-1.5 bg-red-50 border-b border-slate-200 flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-red-900">
                          ❌ 1A. Old Code (Current Implementation)
                        </span>
                        <span className="text-[10px] font-mono text-red-700">Defective / Unoptimized</span>
                      </div>
                      <pre className="p-3.5 font-mono text-[11px] leading-relaxed bg-red-50/20 text-slate-900 whitespace-pre-wrap break-words flex-1">
                        {oldCode}
                      </pre>
                    </div>

                    {/* New Code */}
                    <div className="flex flex-col">
                      <div className="px-3.5 py-1.5 bg-emerald-50 border-b border-slate-200 flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-950">
                          ✅ 1B. New Code (Recommended Implementation)
                        </span>
                        <span className="text-[10px] font-mono font-bold text-emerald-800">
                          Production Target
                        </span>
                      </div>
                      <pre className="p-3.5 font-mono text-[11px] leading-relaxed bg-emerald-50/20 text-slate-900 whitespace-pre-wrap break-words flex-1">
                        {newCode}
                      </pre>
                    </div>
                  </div>

                  {/* Block B: Old Code Merits & Demerits vs. New Code Merits & Demerits */}
                  <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-300 border-b border-slate-300">
                    {/* Old Code Merits & Demerits */}
                    <div className="p-3.5 space-y-2.5 bg-white">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-1">
                        ⚖️ 2A. Old Code — Merits &amp; Demerits
                      </div>
                      <div className="space-y-1">
                        <div className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700">
                          <CheckCircle2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          Merits (Why it was written this way)
                        </div>
                        <ul className="pl-5 list-disc space-y-0.5 text-xs text-slate-600">
                          {comparison.oldCodeBenefits.map((m, i) => (
                            <li key={`om-${i}`}>{m}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="space-y-1">
                        <div className="inline-flex items-center gap-1 text-[11px] font-bold text-red-800">
                          <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                          Demerits (Production risks &amp; costs)
                        </div>
                        <ul className="pl-5 list-disc space-y-0.5 text-xs text-slate-800">
                          {comparison.oldCodeDemerits.map((d, i) => (
                            <li key={`od-${i}`}>{d}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {/* New Code Merits & Demerits */}
                    <div className="p-3.5 space-y-2.5 bg-slate-50/40">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-1">
                        ⚖️ 2B. New Code — Merits &amp; Demerits
                      </div>
                      <div className="space-y-1">
                        <div className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          Merits (Architectural &amp; runtime gains)
                        </div>
                        <ul className="pl-5 list-disc space-y-0.5 text-xs text-slate-800">
                          {comparison.newCodeBenefits.map((m, i) => (
                            <li key={`nm-${i}`}>{m}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="space-y-1">
                        <div className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          Demerits (Implementation trade-offs)
                        </div>
                        <ul className="pl-5 list-disc space-y-0.5 text-xs text-slate-600">
                          {comparison.newCodeDemerits.map((d, i) => (
                            <li key={`nd-${i}`}>{d}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* Block C: Comparative Verdict (Which Is Best & Why) + Concept to Learn */}
                  <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-300">
                    {/* 3. Which Approach Is Best */}
                    <div className="p-3.5 bg-emerald-50/40 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-950">
                          <Award className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          🏆 3. Comparative Verdict: Which Is Best
                        </span>
                        <span className="font-mono text-[10px] font-bold bg-emerald-100 text-emerald-950 border border-emerald-300 px-2 py-0.5 rounded">
                          {comparison.bestApproachVerdict.metricDelta}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-slate-950">
                        {comparison.bestApproachVerdict.headline}
                      </p>
                      <p className="text-xs text-slate-800 leading-relaxed">
                        {comparison.bestApproachVerdict.rationale}
                      </p>
                      <VisualLoadComparisonMeter
                        severity={finding.severity}
                        metricDelta={comparison.bestApproachVerdict.metricDelta}
                      />
                    </div>

                    {/* 4. Engineering Concept to Learn */}
                    <div className="p-3.5 bg-blue-50/35 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-950">
                          <BookOpen className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                          🎓 4. Concept to Learn
                        </span>
                        <span className="text-[10px] font-semibold bg-blue-100 text-blue-900 border border-blue-200 px-2 py-0.5 rounded">
                          {comparison.conceptToLearn.domain}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-slate-950">
                        {comparison.conceptToLearn.topic}
                      </p>
                      <p className="text-xs text-slate-800 leading-relaxed">
                        {comparison.conceptToLearn.principle}
                      </p>
                      <ul className="pl-4 list-disc space-y-0.5 text-[11px] text-slate-700 pt-0.5">
                        {comparison.conceptToLearn.keyTakeaways.map((takeaway, i) => (
                          <li key={`ct-${i}`}>{takeaway}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* 5. Reviewer Inline Code Notes (GitHub-Style Line Comments) */}
                  {finding.notes && finding.notes.length > 0 && (
                    <div className="border-t border-slate-300 bg-amber-50/50 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-amber-950">
                          💬 5. Reviewer Inline Code Notes on Line {finding.lineNumber} ({finding.notes.length})
                        </span>
                        <span className="text-[10px] font-mono text-amber-900 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded">
                          {finding.filePath}:{finding.lineNumber}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {finding.notes.map((note) => (
                          <div
                            key={note.id}
                            className="bg-white border border-amber-200 rounded px-3 py-2 text-xs text-slate-800 space-y-1"
                          >
                            <div className="flex items-center justify-between text-[11px] text-slate-600">
                              <span className="font-bold text-slate-900">{note.authorName}</span>
                              <span className="font-mono text-[10px]">
                                {new Date(note.createdAt).toISOString().slice(0, 16).replace('T', ' ')}
                              </span>
                            </div>
                            <pre className="whitespace-pre-wrap font-sans text-xs text-slate-900 leading-relaxed">
                              {note.content}
                            </pre>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* 4. Consolidated Developer Learning Curriculum */}
        {showCurriculumIndex && uniqueConcepts.length > 0 && (
          <section className="dossier-page-break-inside-avoid border-t-2 border-slate-900 pt-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                🎓 Section 3 · Recommended Developer Learning Curriculum ({uniqueConcepts.length} Core
                Concept{uniqueConcepts.length === 1 ? '' : 's'})
              </h2>
              <span className="text-[11px] text-slate-500">
                Synthesized from PR findings for team upskilling
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {uniqueConcepts.map(({ concept, relatedFindingNumbers }, idx) => (
                <div
                  key={concept.topic}
                  className="border border-slate-300 rounded p-3 bg-slate-50/70 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-950">
                      {idx + 1}. {concept.topic}
                    </span>
                    <span className="text-[10px] font-mono font-semibold text-blue-800 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                      Finding{relatedFindingNumbers.length > 1 ? 's' : ''}{' '}
                      {relatedFindingNumbers.map((n) => `#${n}`).join(', ')}
                    </span>
                  </div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Domain: {concept.domain}
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{concept.principle}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Formal Footer Sign-off */}
        <footer className="border-t border-slate-300 pt-3 flex items-center justify-between text-[11px] text-slate-500 font-mono">
          <span>Trayistats Code Reviewer · Formal PR Engineering Report · Ref {docReferenceId}</span>
          <span>Generated {new Date().toISOString().slice(0, 10)} · Read-Only Advisory Dossier</span>
        </footer>
      </article>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
