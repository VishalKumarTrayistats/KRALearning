import React, { useMemo, useState } from 'react';
import {
  Atom,
  BookMarked,
  Check,
  ChevronDown,
  ChevronUp,
  Database,
  FileCode2,
  Layers,
  Lightbulb,
  Pencil,
  Plus,
  Search,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { BrainRuleModal } from '../components/brain/BrainRuleModal.jsx';
import { BrainTechModal } from '../components/brain/BrainTechModal.jsx';

const PRIORITY_META = {
  must_enforce: { label: 'Must Enforce', badgeClass: 'bg-error/10 text-error border-error/25' },
  high: { label: 'High', badgeClass: 'bg-warning/10 text-warning border-warning/25' },
  recommended: { label: 'Recommended', badgeClass: 'bg-info/10 text-info border-info/25' },
};

function renderTechIcon(slug, className = 'w-3.5 h-3.5') {
  switch (slug) {
    case 'javascript':
      return <FileCode2 className={className} />;
    case 'sql':
      return <Database className={className} />;
    case 'nodejs':
      return <Server className={className} />;
    case 'reactjs':
    case 'react':
      return <Atom className={className} />;
    default:
      return <Layers className={className} />;
  }
}

export const BrainPage = () => {
  const {
    brainTechnologies,
    brainRules,
    brainTips,
    learnedRules,
    addLearnedRule,
    updateLearnedRule,
    deleteLearnedRule,
    recommendationDecisions,
    updateRecommendationDecisionStatus,
    deleteRecommendationDecision,
    addBrainTechnology,
    updateBrainTechnology,
    deleteBrainTechnology,
    addBrainRule,
    updateBrainRule,
    deleteBrainRule,
    quickTeachBrainRule,
    acceptBrainTip,
    dismissBrainTip,
  } = useApp();

  const [selectedTechId, setSelectedTechId] = useState(
    () => brainTechnologies[0]?.id || 'tech-javascript',
  );
  const [activeTab, setActiveTab] = useState('rules');
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [expandedRuleIds, setExpandedRuleIds] = useState({});

  const [showLearnedForm, setShowLearnedForm] = useState(false);
  const [newRuleTitle, setNewRuleTitle] = useState('');
  const [newRuleInstruction, setNewRuleInstruction] = useState('');
  const [decisionFilter, setDecisionFilter] = useState('all');

  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState(null);
  const [prefillTip, setPrefillTip] = useState(null);

  const [techModalOpen, setTechModalOpen] = useState(false);
  const [editingTech, setEditingTech] = useState(null);

  const selectedTech =
    brainTechnologies.find((t) => t.id === selectedTechId) ?? brainTechnologies[0];

  const pendingTips = useMemo(
    () => brainTips.filter((t) => t.status === 'pending'),
    [brainTips],
  );

  const ruleCountsByTech = useMemo(() => {
    const map = new Map();
    for (const rule of brainRules) {
      const cur = map.get(rule.technologyId) ?? { total: 0, active: 0 };
      cur.total += 1;
      if (rule.enabled) cur.active += 1;
      map.set(rule.technologyId, cur);
    }
    return map;
  }, [brainRules]);

  const filteredRules = useMemo(() => {
    if (!selectedTech) return [];
    const q = searchQuery.trim().toLowerCase();
    return brainRules
      .filter((r) => r.technologyId === selectedTech.id)
      .filter((r) => priorityFilter === 'all' || r.priority === priorityFilter)
      .filter((r) => {
        if (!q) return true;
        return (
          r.title.toLowerCase().includes(q) ||
          r.instruction.toLowerCase().includes(q) ||
          (r.filePattern || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const order = { must_enforce: 3, high: 2, recommended: 1 };
        if (order[a.priority] !== order[b.priority]) {
          return order[b.priority] - order[a.priority];
        }
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [brainRules, selectedTech, searchQuery, priorityFilter]);

  const filteredDecisions = useMemo(() => {
    if (decisionFilter === 'all') return recommendationDecisions;
    return recommendationDecisions.filter((d) => d.status === decisionFilter);
  }, [recommendationDecisions, decisionFilter]);

  const toggleRuleExpanded = (id) => {
    setExpandedRuleIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleAddLearnedRule = (e) => {
    e.preventDefault();
    const title = newRuleTitle.trim();
    const instruction = newRuleInstruction.trim();
    if (!title || !instruction) return;
    addLearnedRule({
      title,
      instruction,
      scope: 'global',
      category: 'architecture',
      enabled: true,
    });
    setNewRuleTitle('');
    setNewRuleInstruction('');
    setShowLearnedForm(false);
  };

  const totalActiveRules = brainRules.filter((r) => r.enabled).length;
  const totalMemoryCount = learnedRules.length + recommendationDecisions.length;

  return (
    <div data-testid="brain-page" className="space-y-5 max-w-5xl">
      {/* Simple Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-base-content">Review Rules</h1>
          <p className="text-xs sm:text-sm text-base-content/65 mt-0.5">
            Choose what the AI should enforce or skip during code reviews.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="brain-add-tech-btn"
            onClick={() => {
              setEditingTech(null);
              setTechModalOpen(true);
            }}
            className="btn btn-ghost btn-sm border border-base-300 bg-base-100 gap-1.5 text-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Tech
          </button>
          <button
            type="button"
            data-testid="brain-teach-rule-btn"
            onClick={() => {
              setEditingRule(null);
              setPrefillTip(null);
              setRuleModalOpen(true);
            }}
            className="btn btn-primary btn-sm gap-1.5 text-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Rule
          </button>
        </div>
      </div>

      {/* Top Navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-base-300 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('rules')}
          className={`px-3.5 py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'rules'
              ? 'border-primary text-primary'
              : 'border-transparent text-base-content/65 hover:text-base-content'
          }`}
        >
          Rules ({totalActiveRules})
        </button>
        <button
          type="button"
          data-testid="brain-tips-tab-btn"
          onClick={() => setActiveTab('tips')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'tips'
              ? 'border-primary text-primary'
              : 'border-transparent text-base-content/65 hover:text-base-content'
          }`}
        >
          <Lightbulb className="w-3.5 h-3.5" />
          Suggested Tips
          {pendingTips.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-warning/15 text-warning">
              {pendingTips.length}
            </span>
          )}
        </button>
        <button
          type="button"
          data-testid="brain-memory-tab-btn"
          onClick={() => setActiveTab('memory')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'memory'
              ? 'border-primary text-primary'
              : 'border-transparent text-base-content/65 hover:text-base-content'
          }`}
        >
          <BookMarked className="w-3.5 h-3.5" />
          Memory ({totalMemoryCount})
        </button>
      </div>

      {/* TAB 1: Technology Rules (Simple Pill Selector + Clean List) */}
      {activeTab === 'rules' && (
        <div className="space-y-4">
          {/* Tech Stack Pills */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {brainTechnologies.map((tech) => {
              const counts = ruleCountsByTech.get(tech.id) ?? { total: 0, active: 0 };
              const isSelected = selectedTech?.id === tech.id;
              return (
                <button
                  key={tech.id}
                  type="button"
                  data-testid={`brain-tech-item-${tech.slug}`}
                  onClick={() => setSelectedTechId(tech.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-primary text-primary-content border-primary'
                      : 'bg-base-100 text-base-content/75 border-base-300 hover:bg-base-200'
                  }`}
                >
                  {renderTechIcon(tech.slug)}
                  <span>{tech.name}</span>
                  <span
                    className={`text-[10px] font-mono ${
                      isSelected ? 'text-primary-content/80' : 'text-base-content/50'
                    }`}
                  >
                    {counts.active}/{counts.total}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search & Priority Filter */}
          <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center sm:justify-between">
            <label className="input input-bordered input-sm flex items-center gap-2 bg-base-100 flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-base-content/45 shrink-0" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search ${selectedTech?.name || ''} rules...`}
                className="grow text-xs"
              />
            </label>

            <div className="flex items-center gap-2">
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                aria-label="Filter rules by priority"
                className="select select-bordered select-sm text-xs bg-base-100"
              >
                <option value="all">All Priorities</option>
                <option value="must_enforce">Must Enforce</option>
                <option value="high">High</option>
                <option value="recommended">Recommended</option>
              </select>

              {selectedTech && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingTech(selectedTech);
                    setTechModalOpen(true);
                  }}
                  title="Edit technology settings"
                  className="btn btn-ghost btn-sm btn-square border border-base-300 bg-base-100"
                >
                  <Pencil className="w-3.5 h-3.5 text-base-content/65" />
                </button>
              )}
            </div>
          </div>

          {/* Clean Rule List */}
          {filteredRules.length === 0 ? (
            <div className="bg-base-100 border border-base-300 rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-medium text-base-content">No rules found</p>
              <p className="text-xs text-base-content/60">
                Add a rule to tell the AI what to check in {selectedTech?.name || 'this stack'}.
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingRule(null);
                  setPrefillTip(null);
                  setRuleModalOpen(true);
                }}
                className="btn btn-primary btn-xs mt-2 gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Rule
              </button>
            </div>
          ) : (
            <div className="bg-base-100 border border-base-300 rounded-xl divide-y divide-base-200 overflow-hidden">
              {filteredRules.map((rule) => {
                const pMeta = PRIORITY_META[rule.priority] ?? PRIORITY_META.recommended;
                const expanded = Boolean(expandedRuleIds[rule.id]);
                const hasExamples = Boolean(rule.badExample || rule.goodExample);

                return (
                  <div
                    key={rule.id}
                    data-testid={`brain-rule-card-${rule.id}`}
                    className={`p-3.5 sm:px-4 transition-colors ${
                      rule.enabled ? '' : 'opacity-60'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        className="toggle toggle-primary toggle-xs mt-1 shrink-0"
                        checked={rule.enabled}
                        aria-label={`Toggle rule ${rule.title}`}
                        onChange={(e) =>
                          updateBrainRule(rule.id, { enabled: e.target.checked })
                        }
                      />

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-base-content">
                            {rule.title}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${pMeta.badgeClass}`}
                          >
                            {pMeta.label}
                          </span>
                          {(rule.timesApplied || 0) > 0 && (
                            <span className="text-[10px] font-mono text-base-content/55">
                              Caught {rule.timesApplied}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-base-content/70 leading-relaxed">
                          {rule.instruction}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {hasExamples && (
                          <button
                            type="button"
                            onClick={() => toggleRuleExpanded(rule.id)}
                            aria-label="Show code examples"
                            className="btn btn-ghost btn-xs btn-square text-base-content/55"
                          >
                            {expanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRule(rule);
                            setPrefillTip(null);
                            setRuleModalOpen(true);
                          }}
                          aria-label={`Edit rule ${rule.title}`}
                          className="btn btn-ghost btn-xs btn-square text-base-content/55"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteBrainRule(rule.id)}
                          aria-label={`Delete rule ${rule.title}`}
                          className="btn btn-ghost btn-xs btn-square text-error/70 hover:text-error"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {expanded && hasExamples && (
                      <div className="mt-3 ml-9 grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                        {rule.badExample && (
                          <div className="rounded-lg bg-error/5 border border-error/20 p-2.5">
                            <p className="text-[10px] font-semibold text-error uppercase mb-1">
                              Avoid
                            </p>
                            <pre className="font-mono whitespace-pre-wrap break-words text-base-content/85">
                              {rule.badExample}
                            </pre>
                          </div>
                        )}
                        {rule.goodExample && (
                          <div className="rounded-lg bg-success/5 border border-success/20 p-2.5">
                            <p className="text-[10px] font-semibold text-success uppercase mb-1">
                              Prefer
                            </p>
                            <pre className="font-mono whitespace-pre-wrap break-words text-base-content/85">
                              {rule.goodExample}
                            </pre>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Suggested Tips */}
      {activeTab === 'tips' && (
        <div className="space-y-3">
          {pendingTips.length === 0 ? (
            <div className="bg-base-100 border border-base-300 rounded-xl p-8 text-center">
              <p className="text-sm font-medium text-base-content">No suggested tips right now</p>
              <p className="text-xs text-base-content/60 mt-1">
                New rule suggestions appear here automatically after code reviews.
              </p>
            </div>
          ) : (
            <div className="bg-base-100 border border-base-300 rounded-xl divide-y divide-base-200 overflow-hidden">
              {pendingTips.map((tip) => (
                <div
                  key={tip.id}
                  data-testid={`brain-inbox-tip-${tip.id}`}
                  className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-primary">{tip.technologyName}</span>
                      <span className="text-base-content/35">·</span>
                      <span className="font-semibold text-base-content">{tip.title}</span>
                    </div>
                    <p className="text-xs text-base-content/70 leading-relaxed">
                      {tip.suggestedInstruction}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => acceptBrainTip(tip.id)}
                      className="btn btn-primary btn-xs gap-1"
                    >
                      <Check className="w-3 h-3" />
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRule(null);
                        setPrefillTip(tip);
                        setRuleModalOpen(true);
                      }}
                      className="btn btn-ghost btn-xs border border-base-300"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => dismissBrainTip(tip.id)}
                      aria-label={`Dismiss ${tip.title}`}
                      className="btn btn-ghost btn-xs btn-square text-base-content/50"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Learned Rules & Saved Decisions */}
      {activeTab === 'memory' && (
        <div className="space-y-5">
          {/* Learned Rules */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-base-content">
                Learned Rules ({learnedRules.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowLearnedForm((v) => !v)}
                className="btn btn-ghost btn-xs border border-base-300 gap-1"
              >
                <Plus className="w-3 h-3" />
                {showLearnedForm ? 'Cancel' : 'Add'}
              </button>
            </div>

            {showLearnedForm && (
              <form
                onSubmit={handleAddLearnedRule}
                className="bg-base-100 border border-base-300 rounded-xl p-4 space-y-3"
              >
                <input
                  type="text"
                  value={newRuleTitle}
                  onChange={(e) => setNewRuleTitle(e.target.value)}
                  placeholder="Short rule title (e.g. Skip mock files in tests)"
                  className="input input-bordered input-sm w-full text-xs"
                  required
                />
                <textarea
                  value={newRuleInstruction}
                  onChange={(e) => setNewRuleInstruction(e.target.value)}
                  placeholder="What should the AI remember?"
                  rows={2}
                  className="textarea textarea-bordered w-full text-xs"
                  required
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowLearnedForm(false)}
                    className="btn btn-ghost btn-xs"
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary btn-xs">
                    Save Rule
                  </button>
                </div>
              </form>
            )}

            {learnedRules.length === 0 ? (
              <div className="bg-base-100 border border-base-300 rounded-xl p-6 text-center text-xs text-base-content/60">
                No learned rules yet. Dismissing a finding or teaching the AI adds rules here.
              </div>
            ) : (
              <div className="bg-base-100 border border-base-300 rounded-xl divide-y divide-base-200 overflow-hidden">
                {learnedRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="p-3.5 flex items-start gap-3"
                  >
                    <input
                      type="checkbox"
                      className="toggle toggle-primary toggle-xs mt-1 shrink-0"
                      checked={rule.enabled}
                      onChange={(e) =>
                        updateLearnedRule(rule.id, { enabled: e.target.checked })
                      }
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-base-content">{rule.title}</p>
                      <p className="text-xs text-base-content/65 mt-0.5">{rule.instruction}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteLearnedRule(rule.id)}
                      aria-label={`Delete learned rule ${rule.title}`}
                      className="btn btn-ghost btn-xs btn-square text-error/70 hover:text-error shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Past Decisions Ledger (Compact) */}
          <section data-testid="recommendation-decision-ledger" className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-base-content">
                Saved Decisions ({filteredDecisions.length})
              </h2>
              <select
                value={decisionFilter}
                onChange={(e) => setDecisionFilter(e.target.value)}
                aria-label="Filter saved decisions"
                className="select select-bordered select-xs text-xs bg-base-100"
              >
                <option value="all">All Statuses</option>
                <option value="applied_by_dev">Applied</option>
                <option value="accepted">Accepted</option>
                <option value="dismissed_false_positive">False Positive</option>
              </select>
            </div>

            {filteredDecisions.length === 0 ? (
              <div className="bg-base-100 border border-base-300 rounded-xl p-6 text-center text-xs text-base-content/60">
                No saved review decisions yet.
              </div>
            ) : (
              <div className="bg-base-100 border border-base-300 rounded-xl divide-y divide-base-200 overflow-hidden">
                {filteredDecisions.map((d) => (
                  <div
                    key={d.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-base-content truncate">{d.title}</p>
                      <p className="text-base-content/55 font-mono text-[11px] truncate">
                        {d.filePath} · {d.status.replace(/_/g, ' ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        value={d.status}
                        onChange={(e) =>
                          updateRecommendationDecisionStatus(d.id, e.target.value)
                        }
                        aria-label={`Update decision status for ${d.title}`}
                        className="select select-bordered select-xs text-[11px]"
                      >
                        <option value="open">Open</option>
                        <option value="accepted">Accepted</option>
                        <option value="applied_by_dev">Applied</option>
                        <option value="dismissed_false_positive">False Positive</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => deleteRecommendationDecision(d.id)}
                        aria-label={`Delete decision ${d.title}`}
                        className="btn btn-ghost btn-xs btn-square text-error/70 hover:text-error"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <BrainRuleModal
        open={ruleModalOpen}
        technologies={brainTechnologies}
        defaultTechnologyId={selectedTech?.id || brainTechnologies[0]?.id || 'tech-javascript'}
        editingRule={editingRule}
        prefillTip={prefillTip}
        onClose={() => {
          setRuleModalOpen(false);
          setEditingRule(null);
          setPrefillTip(null);
        }}
        onQuickTeach={quickTeachBrainRule}
        onSave={(input) => {
          if (editingRule) {
            updateBrainRule(editingRule.id, input);
          } else if (input.fromTipId) {
            acceptBrainTip(input.fromTipId, input);
          } else {
            addBrainRule(input);
          }
          setActiveTab('rules');
        }}
      />

      <BrainTechModal
        open={techModalOpen}
        editingTech={editingTech}
        onClose={() => {
          setTechModalOpen(false);
          setEditingTech(null);
        }}
        onSave={(input) => {
          if (editingTech) {
            updateBrainTechnology(editingTech.id, input);
          } else {
            addBrainTechnology(input);
          }
          setActiveTab('rules');
        }}
        onDelete={(id) => {
          deleteBrainTechnology(id);
          setSelectedTechId(brainTechnologies.find((t) => t.id !== id)?.id || '');
        }}
      />
    </div>
  );
};
