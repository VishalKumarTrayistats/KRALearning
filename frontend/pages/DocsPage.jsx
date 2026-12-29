import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  GitBranch,
  Info,
  Lightbulb,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { apiUrl } from '../services/http.js';
import { countMatchingSections, DOC_CHAPTERS, filterDocChapters } from '../utils/docsCatalog.js';

const MOBILE_CHAPTER_LABELS = {
  'getting-started': '01. Quick Start',
  'git-integration': '02. Git & GitHub',
  'menus-reference': '03. All Menus',
  'pr-review-features': '04. PR Workspace',
  'brain-and-rules': '05. Brain & Rules',
  'scoring-and-security': '06. Scoring & Security',
};

export const DocsPage = () => {
  const { navigate, githubStatus } = useApp();
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedBlockKey, setCopiedBlockKey] = useState(null);

  const filteredChapters = useMemo(
    () => filterDocChapters(DOC_CHAPTERS, selectedCategory, searchQuery),
    [selectedCategory, searchQuery],
  );

  const totalMatchingTopics = useMemo(
    () => countMatchingSections(filteredChapters),
    [filteredChapters],
  );

  const totalReadMinutes = useMemo(
    () => DOC_CHAPTERS.reduce((sum, ch) => sum + ch.readTimeMin, 0),
    [],
  );

  const activeChapterIndex = useMemo(() => {
    if (selectedCategory === 'all') return -1;
    return DOC_CHAPTERS.findIndex((c) => c.id === selectedCategory);
  }, [selectedCategory]);

  const prevChapter =
    activeChapterIndex > 0 ? DOC_CHAPTERS[activeChapterIndex - 1] : null;
  const nextChapter =
    activeChapterIndex >= 0 && activeChapterIndex < DOC_CHAPTERS.length - 1
      ? DOC_CHAPTERS[activeChapterIndex + 1]
      : null;

  const handleCopyCode = async (key, code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedBlockKey(key);
      setTimeout(() => {
        setCopiedBlockKey((cur) => (cur === key ? null : cur));
      }, 1800);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  const handleScrollToSection = (chapterId, sectionId) => {
    if (selectedCategory !== 'all' && selectedCategory !== chapterId) {
      setSelectedCategory(chapterId);
    }
    requestAnimationFrame(() => {
      const el = document.getElementById(`doc-section-${sectionId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  };

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('all');
  };

  const liveWebhookUrl =
    typeof window !== 'undefined'
      ? apiUrl('/api/v1/webhooks/github').startsWith('http')
        ? apiUrl('/api/v1/webhooks/github')
        : `${window.location.origin}${apiUrl('/api/v1/webhooks/github')}`
      : '/api/v1/webhooks/github';

  return (
    <div className="space-y-6 pb-10 min-w-0 max-w-full">
      {/* Header Banner */}
      <section className="card bg-base-100 border border-base-300 min-w-0">
        <div className="card-body p-6 sm:p-8 gap-5">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-medium text-base-content/60">
                Documentation &amp; Platform Handbook · {DOC_CHAPTERS.length} Guides · {totalReadMinutes} min total read
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-base-content">
                Trayistats User Guide &amp; Git Integration Docs
              </h1>
              <p className="text-sm text-base-content/70 leading-relaxed">
                Step-by-step instructions covering GitHub OAuth &amp; webhooks, every sidebar menu,
                Technology Brain rule authoring, 8-axis quality scoring, and read-only safety controls.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedCategory('git-integration')}
                className="btn btn-outline btn-sm gap-2 whitespace-nowrap"
              >
                <GitBranch className="w-3.5 h-3.5" />
                Git Setup Guide
              </button>
              <button
                type="button"
                onClick={() => navigate('settings')}
                className="btn btn-primary btn-sm gap-2 whitespace-nowrap"
              >
                GitHub &amp; Settings
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Search & Quick Status Strip */}
          <div className="pt-4 border-t border-base-300 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <label className="input input-bordered bg-base-200/60 border-base-300 flex items-center gap-2.5 w-full md:max-w-lg focus-within:bg-base-100">
              <Search className="w-4 h-4 text-base-content/50 shrink-0" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search docs: GitHub OAuth, webhook, Brain, Smart Delta, Settings..."
                aria-label="Search documentation"
                className="grow text-sm text-base-content placeholder:text-base-content/45"
              />
              {searchQuery.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear documentation search"
                  className="btn btn-ghost btn-xs btn-square text-base-content/60"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </label>

            <div className="flex items-center gap-2 text-xs text-base-content/65 tabular-nums flex-wrap">
              <span>
                Showing <strong className="text-base-content">{totalMatchingTopics}</strong>{' '}
                {totalMatchingTopics === 1 ? 'topic' : 'topics'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                GitHub status:{' '}
                <strong className={githubStatus.connected ? 'text-success' : 'text-base-content'}>
                  {githubStatus.connected && githubStatus.user
                    ? `Connected (@${githubStatus.user.login})`
                    : 'Public repos ready'}
                </strong>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Mobile Chapter Switcher */}
      <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full min-w-0">
        <button
          type="button"
          onClick={() => setSelectedCategory('all')}
          className={`btn btn-sm whitespace-nowrap shrink-0 ${
            selectedCategory === 'all'
              ? 'btn-primary'
              : 'btn-ghost bg-base-100 border border-base-300'
          }`}
        >
          All Guides
        </button>
        {DOC_CHAPTERS.map((chapter) => (
          <button
            key={chapter.id}
            type="button"
            onClick={() => setSelectedCategory(chapter.id)}
            className={`btn btn-sm whitespace-nowrap shrink-0 ${
              selectedCategory === chapter.id
                ? 'btn-primary'
                : 'btn-ghost bg-base-100 border border-base-300'
            }`}
          >
            {MOBILE_CHAPTER_LABELS[chapter.id]}
          </button>
        ))}
      </div>

      {/* Main 2-Column Documentation Body */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start min-w-0">
        {/* Left Sticky Table of Contents Rail */}
        <aside
          aria-label="Documentation chapters"
          className="hidden lg:block lg:col-span-4 xl:col-span-3 sticky top-20 space-y-4"
        >
          <div className="card bg-base-100 border border-base-300">
            <div className="card-body p-4 gap-1.5">
              <div className="flex items-center justify-between px-2 pb-2 border-b border-base-300 mb-1">
                <span className="text-xs font-semibold text-base-content/75 flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-primary" />
                  Documentation Index
                </span>
                {selectedCategory !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('all')}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    View all
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-between gap-2 ${
                  selectedCategory === 'all'
                    ? 'bg-base-200 text-base-content border border-base-300'
                    : 'text-base-content/70 hover:bg-base-200/70 hover:text-base-content'
                }`}
              >
                <span>All Documentation Chapters</span>
                <span className="font-mono text-[11px] text-base-content/55 tabular-nums">
                  {DOC_CHAPTERS.length}
                </span>
              </button>

              {DOC_CHAPTERS.map((chapter) => {
                const isSelected = selectedCategory === chapter.id;
                return (
                  <div key={chapter.id} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => setSelectedCategory(chapter.id)}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors flex items-start justify-between gap-2 ${
                        isSelected
                          ? 'bg-primary/10 text-primary font-semibold border border-primary/20'
                          : 'text-base-content/75 font-medium hover:bg-base-200/70 hover:text-base-content'
                      }`}
                    >
                      <span className="leading-snug">
                        <span className="font-mono mr-1.5 opacity-70">{chapter.number}.</span>
                        {chapter.title}
                      </span>
                      <span className="font-mono text-[11px] opacity-60 tabular-nums shrink-0 mt-0.5">
                        {chapter.sections.length}
                      </span>
                    </button>

                    {isSelected && (
                      <div className="pl-5 pr-2 py-1 space-y-1">
                        {chapter.sections.map((sec) => (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => handleScrollToSection(chapter.id, sec.id)}
                            className="w-full text-left text-[11.5px] text-base-content/65 hover:text-primary py-1 leading-snug block transition-colors"
                          >
                            {sec.title}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Webhook Quick Endpoint Reference */}
          <div className="card bg-base-100 border border-base-300">
            <div className="card-body p-4 gap-2.5">
              <p className="text-xs font-semibold text-base-content">Your Webhook Endpoint</p>
              <p className="text-xs text-base-content/65 leading-relaxed">
                Use this endpoint when configuring GitHub Pull Request webhooks:
              </p>
              <code className="block text-[11px] font-mono bg-base-200 border border-base-300 rounded-lg px-2.5 py-2 text-base-content break-all">
                {liveWebhookUrl}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyCode('sidebar-webhook', liveWebhookUrl)}
                className="btn btn-outline btn-xs w-full gap-1.5"
              >
                {copiedBlockKey === 'sidebar-webhook' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-success" />
                    Copied Webhook URL
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Webhook URL
                  </>
                )}
              </button>
            </div>
          </div>
        </aside>

        {/* Right Documentation Content Column */}
        <div className="lg:col-span-8 xl:col-span-9 space-y-6 min-w-0">
          {filteredChapters.length === 0 ? (
            <div className="card bg-base-100 border border-base-300 min-w-0">
              <div className="card-body p-10 text-center items-center gap-3">
                <Search className="w-8 h-8 text-base-content/35" />
                <h2 className="text-base font-bold text-base-content">
                  No matching documentation found
                </h2>
                <p className="text-sm text-base-content/65 max-w-md">
                  No chapters or menu references matched &ldquo;{searchQuery}&rdquo;. Try another
                  keyword such as GitHub, OAuth, Brain, Smart Delta, or Webhook.
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="btn btn-primary btn-sm mt-1"
                >
                  Reset Search &amp; Filters
                </button>
              </div>
            </div>
          ) : (
            filteredChapters.map((chapter) => (
              <article
                key={chapter.id}
                id={`doc-chapter-${chapter.id}`}
                className="card bg-base-100 border border-base-300 min-w-0"
              >
                <div className="card-body p-6 sm:p-8 space-y-7">
                  {/* Chapter Header */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-base-300">
                    <div className="space-y-1.5 max-w-2xl">
                      <p className="text-xs font-medium text-base-content/60 tabular-nums">
                        Chapter {chapter.number} · {chapter.readTimeMin} min read ·{' '}
                        {chapter.sections.length}{' '}
                        {chapter.sections.length === 1 ? 'section' : 'sections'}
                      </p>
                      <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-base-content">
                        {chapter.number}. {chapter.title}
                      </h2>
                      <p className="text-sm text-base-content/70 leading-relaxed">
                        {chapter.tagline}
                      </p>
                    </div>

                    {chapter.targetPage && chapter.targetLabel && (
                      <button
                        type="button"
                        onClick={() => navigate(chapter.targetPage)}
                        className="btn btn-outline btn-sm gap-1.5 whitespace-nowrap shrink-0"
                      >
                        {chapter.targetLabel}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Chapter Subsections */}
                  <div className="divide-y divide-base-300">
                    {chapter.sections.map((section, idx) => (
                      <section
                        key={section.id}
                        id={`doc-section-${section.id}`}
                        className={idx === 0 ? 'pb-7 space-y-4' : 'py-7 last:pb-0 space-y-4'}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <h3 className="text-base sm:text-lg font-semibold text-base-content">
                            {section.title}
                          </h3>
                          {section.quickLink && (
                            <button
                              type="button"
                              onClick={() => navigate(section.quickLink.targetPage)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto"
                            >
                              {section.quickLink.label}
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <p className="text-sm text-base-content/75 leading-relaxed max-w-3xl">
                          {section.summary}
                        </p>

                        {/* Numbered Setup Steps */}
                        {section.steps && section.steps.length > 0 && (
                          <ol className="space-y-2.5 max-w-3xl">
                            {section.steps.map((step, sIdx) => (
                              <li
                                key={sIdx}
                                className="flex items-start gap-3 text-sm text-base-content/85 leading-relaxed"
                              >
                                <span className="w-6 h-6 rounded-md bg-base-200 border border-base-300 text-xs font-mono font-semibold text-base-content flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                                  {sIdx + 1}
                                </span>
                                <span>{step}</span>
                              </li>
                            ))}
                          </ol>
                        )}

                        {/* Feature / Capability Bullets */}
                        {section.bullets && section.bullets.length > 0 && (
                          <ul className="space-y-2 max-w-3xl">
                            {section.bullets.map((bullet, bIdx) => {
                              const colonIndex = bullet.indexOf(':');
                              const hasLead = colonIndex > 0 && colonIndex < 44;
                              return (
                                <li
                                  key={bIdx}
                                  className="flex items-start gap-2.5 text-sm text-base-content/80 leading-relaxed"
                                >
                                  <span
                                    aria-hidden="true"
                                    className="w-1.5 h-1.5 rounded-full bg-primary/70 shrink-0 mt-2"
                                  />
                                  <span>
                                    {hasLead ? (
                                      <>
                                        <strong className="text-base-content font-semibold">
                                          {bullet.slice(0, colonIndex + 1)}
                                        </strong>
                                        {bullet.slice(colonIndex + 1)}
                                      </>
                                    ) : (
                                      bullet
                                    )}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        )}

                        {/* Complete Menu Directory Table */}
                        {section.menuRows && section.menuRows.length > 0 && (
                          <div className="overflow-x-auto border border-base-300 rounded-xl">
                            <table className="table table-sm w-full text-left">
                              <thead className="bg-base-200/80 text-xs text-base-content/75">
                                <tr>
                                  <th className="font-semibold">Menu</th>
                                  <th className="font-semibold">Purpose</th>
                                  <th className="font-semibold">Key Actions</th>
                                  <th className="font-semibold text-right">Go</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-base-300 text-xs sm:text-[13px]">
                                {section.menuRows.map((row) => (
                                  <tr key={row.menuName} className="hover:bg-base-200/40 align-top">
                                    <td className="font-semibold text-base-content whitespace-nowrap">
                                      {row.menuName}
                                    </td>
                                    <td className="text-base-content/75 leading-relaxed min-w-[240px]">
                                      {row.purpose}
                                    </td>
                                    <td className="text-base-content/75 min-w-[200px]">
                                      <ul className="space-y-1">
                                        {row.keyActions.map((act) => (
                                          <li key={act} className="leading-snug">
                                            · {act}
                                          </li>
                                        ))}
                                      </ul>
                                    </td>
                                    <td className="text-right whitespace-nowrap">
                                      {row.menuName === 'Docs' ? (
                                        <span className="text-[11px] font-medium text-base-content/50">
                                          Current page
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => navigate(row.targetPage)}
                                          className="btn btn-ghost btn-xs text-primary font-semibold gap-1"
                                        >
                                          Open
                                          <ArrowRight className="w-3 h-3" />
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* Copyable Code / Config Block */}
                        {section.codeBlock && (
                          <div className="border border-base-300 rounded-xl overflow-hidden bg-base-200/70">
                            <div className="px-4 py-2.5 border-b border-base-300 flex items-center justify-between gap-2 bg-base-200">
                              <span className="text-xs font-medium text-base-content/80">
                                {section.codeBlock.label} · {section.codeBlock.language}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyCode(
                                    `${section.id}-code`,
                                    section.codeBlock.code,
                                  )
                                }
                                className="btn btn-ghost btn-xs gap-1.5 text-xs"
                              >
                                {copiedBlockKey === `${section.id}-code` ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-success" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    Copy
                                  </>
                                )}
                              </button>
                            </div>
                            <pre className="p-4 overflow-x-auto text-xs font-mono text-base-content leading-relaxed">
                              <code>{section.codeBlock.code}</code>
                            </pre>
                          </div>
                        )}

                        {/* Subtle Hairline Callout (No thick left border) */}
                        {section.callout && (
                          <div className="rounded-xl border border-base-300 bg-base-200/60 p-4 flex items-start gap-3 max-w-3xl">
                            <span className="mt-0.5 shrink-0 text-primary">
                              {section.callout.tone === 'safety' ? (
                                <ShieldCheck className="w-4 h-4 text-success" />
                              ) : section.callout.tone === 'tip' ? (
                                <Lightbulb className="w-4 h-4 text-warning" />
                              ) : (
                                <Info className="w-4 h-4 text-info" />
                              )}
                            </span>
                            <div className="space-y-1 text-xs sm:text-[13px] leading-relaxed">
                              <p className="font-semibold text-base-content">
                                {section.callout.title}
                              </p>
                              <p className="text-base-content/75">{section.callout.body}</p>
                            </div>
                          </div>
                        )}
                      </section>
                    ))}
                  </div>
                </div>
              </article>
            ))
          )}

          {/* Single-Chapter Footer Pager */}
          {selectedCategory !== 'all' && (prevChapter || nextChapter) && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
              {prevChapter ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory(prevChapter.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="btn btn-outline btn-sm justify-start gap-2 h-auto py-2.5 px-4 text-left"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                  <span>
                    <span className="block text-[11px] font-normal text-base-content/60">
                      Previous Guide
                    </span>
                    <span className="font-semibold text-base-content">
                      {prevChapter.number}. {prevChapter.title}
                    </span>
                  </span>
                </button>
              ) : (
                <div />
              )}

              {nextChapter && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory(nextChapter.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="btn btn-outline btn-sm justify-end gap-2 h-auto py-2.5 px-4 text-right"
                >
                  <span>
                    <span className="block text-[11px] font-normal text-base-content/60">
                      Next Guide
                    </span>
                    <span className="font-semibold text-base-content">
                      {nextChapter.number}. {nextChapter.title}
                    </span>
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
