import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';

const LAYER_OPTIONS = [
  'DAO',
  'Service',
  'Controller',
  'UI Component',
  'Middleware',
  'Migration',
  'Worker / Queue',
  'Utility',
];

function deriveTitleFromInstruction(text) {
  const clean = text.trim().replace(/\s+/g, ' ');
  const firstSentence = clean.split(/[.!?\n]/)[0].trim();
  if (firstSentence.length <= 60) return firstSentence;
  return `${firstSentence.slice(0, 57).trimEnd()}…`;
}

export const BrainRuleModal = ({
  open,
  technologies,
  defaultTechnologyId,
  editingRule,
  prefillTip,
  onClose,
  onSave,
}) => {
  const [technologyId, setTechnologyId] = useState(defaultTechnologyId);
  const [instruction, setInstruction] = useState('');
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState('high');
  const [targetLayers, setTargetLayers] = useState([]);
  const [filePattern, setFilePattern] = useState('');
  const [badExample, setBadExample] = useState('');
  const [goodExample, setGoodExample] = useState('');
  const [source, setSource] = useState('manual');
  const [showMore, setShowMore] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setShowMore(Boolean(editingRule));

    if (editingRule) {
      setTechnologyId(editingRule.technologyId);
      setTitle(editingRule.title || '');
      setInstruction(editingRule.instruction || '');
      setPriority(editingRule.priority || 'high');
      setTargetLayers(editingRule.targetLayers || []);
      setFilePattern(editingRule.filePattern || '');
      setBadExample(editingRule.badExample || '');
      setGoodExample(editingRule.goodExample || '');
      setSource(editingRule.source || 'manual');
    } else if (prefillTip) {
      setTechnologyId(prefillTip.technologyId);
      setTitle(prefillTip.title || '');
      setInstruction(prefillTip.suggestedInstruction || '');
      setPriority(prefillTip.priority || 'high');
      setTargetLayers(prefillTip.targetLayers || []);
      setFilePattern(prefillTip.filePattern || '');
      setBadExample(prefillTip.badExample || '');
      setGoodExample(prefillTip.goodExample || '');
      setSource('scan_tip');
    } else {
      setTechnologyId(defaultTechnologyId || technologies[0]?.id || 'tech-javascript');
      setTitle('');
      setInstruction('');
      setPriority('high');
      setTargetLayers([]);
      setFilePattern('');
      setBadExample('');
      setGoodExample('');
      setSource('manual');
    }
  }, [open, editingRule, prefillTip, defaultTechnologyId, technologies]);

  if (!open) return null;

  const selectedTech = technologies.find((t) => t.id === technologyId);

  const toggleLayer = (layer) => {
    setTargetLayers((prev) =>
      prev.includes(layer) ? prev.filter((l) => l !== layer) : [...prev, layer],
    );
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleanInstruction = instruction.trim();
    if (!cleanInstruction) {
      setError('Please enter an instruction.');
      return;
    }

    const finalTitle = title.trim() || deriveTitleFromInstruction(cleanInstruction);
    onSave({
      technologyId,
      title: finalTitle,
      instruction: cleanInstruction,
      priority,
      targetLayers,
      filePattern: filePattern.trim(),
      badExample: badExample.trim(),
      goodExample: goodExample.trim(),
      source,
      fromTipId: prefillTip?.id,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="brain-rule-modal-title"
    >
      <div className="bg-base-100 text-base-content border border-base-300 rounded-box shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-base-300 flex items-center justify-between shrink-0">
          <h2 id="brain-rule-modal-title" className="text-sm sm:text-base font-bold truncate">
            {editingRule
              ? 'Edit Rule'
              : `Add ${selectedTech?.name || ''} Rule`}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="btn btn-ghost btn-xs btn-square"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <div>
            <label
              htmlFor="rule-tech-select"
              className="block text-xs font-semibold text-base-content/80 mb-1"
            >
              Technology
            </label>
            <select
              id="rule-tech-select"
              value={technologyId}
              onChange={(e) => setTechnologyId(e.target.value)}
              className="select select-bordered select-sm w-full bg-base-100 text-xs sm:text-sm"
            >
              {technologies.map((tech) => (
                <option key={tech.id} value={tech.id}>
                  {tech.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="rule-instruction-input"
              className="block text-xs font-semibold text-base-content/80 mb-1"
            >
              Instruction
            </label>
            <textarea
              id="rule-instruction-input"
              autoFocus
              rows={4}
              value={instruction}
              onChange={(e) => {
                setInstruction(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Always use parameterized SQL queries to prevent SQL injection."
              className="textarea textarea-bordered w-full text-xs sm:text-sm leading-relaxed bg-base-100"
            />
          </div>

          {/* Optional Advanced Fields (Collapsed by default) */}
          <div className="border border-base-300 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              className="w-full px-3.5 py-2 flex items-center justify-between text-xs font-medium text-base-content/75 bg-base-200/50 hover:bg-base-200 transition-colors"
            >
              <span>More options (optional)</span>
              {showMore ? (
                <ChevronUp className="w-3.5 h-3.5 text-base-content/50" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-base-content/50" />
              )}
            </button>

            {showMore && (
              <div className="p-3.5 space-y-3 border-t border-base-200 bg-base-100">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="rule-title-input"
                      className="block text-[11px] font-medium text-base-content/75 mb-1"
                    >
                      Title (auto-generated if blank)
                    </label>
                    <input
                      id="rule-title-input"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Short label"
                      className="input input-bordered input-xs w-full bg-base-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="rule-priority-select"
                      className="block text-[11px] font-medium text-base-content/75 mb-1"
                    >
                      Priority
                    </label>
                    <select
                      id="rule-priority-select"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value)}
                      className="select select-bordered select-xs w-full bg-base-100"
                    >
                      <option value="must_enforce">Must Enforce</option>
                      <option value="high">High</option>
                      <option value="recommended">Recommended</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="rule-file-pattern"
                    className="block text-[11px] font-medium text-base-content/75 mb-1"
                  >
                    File Pattern
                  </label>
                  <input
                    id="rule-file-pattern"
                    type="text"
                    value={filePattern}
                    onChange={(e) => setFilePattern(e.target.value)}
                    placeholder="e.g. *dao*, *.sql"
                    className="input input-bordered input-xs w-full font-mono bg-base-100"
                  />
                </div>

                <div>
                  <p className="text-[11px] font-medium text-base-content/75 mb-1.5">
                    Target Layers
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {LAYER_OPTIONS.map((layer) => {
                      const active = targetLayers.includes(layer);
                      return (
                        <button
                          key={layer}
                          type="button"
                          onClick={() => toggleLayer(layer)}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                            active
                              ? 'bg-primary text-primary-content border-primary'
                              : 'bg-base-100 text-base-content/70 border-base-300 hover:bg-base-200'
                          }`}
                        >
                          {layer}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="rule-bad-example"
                      className="block text-[11px] font-medium text-error mb-1"
                    >
                      Avoid (optional)
                    </label>
                    <textarea
                      id="rule-bad-example"
                      rows={2}
                      value={badExample}
                      onChange={(e) => setBadExample(e.target.value)}
                      placeholder="Bad code example"
                      className="textarea textarea-bordered w-full text-[11px] font-mono bg-base-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="rule-good-example"
                      className="block text-[11px] font-medium text-success mb-1"
                    >
                      Prefer (optional)
                    </label>
                    <textarea
                      id="rule-good-example"
                      rows={2}
                      value={goodExample}
                      onChange={(e) => setGoodExample(e.target.value)}
                      placeholder="Good code example"
                      className="textarea textarea-bordered w-full text-[11px] font-mono bg-base-100"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {error && (
            <p className="text-xs text-error bg-error/10 border border-error/25 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn btn-ghost btn-sm">
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm">
              Save Rule
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
