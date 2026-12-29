import React, { useEffect, useState } from 'react';
import { Layers, X } from 'lucide-react';

const PRESET_STACKS = [
  {
    name: 'MongoDB',
    description: 'Schema indexes, lean queries, aggregation pipelines, and Mongoose projection discipline.',
    filePatterns: '*model*, *schema*, *repo*, *.ts, *.js',
    detectionKeywords: 'mongoose, .find(, aggregate(, ObjectId, MongoClient, .lean()',
  },
  {
    name: 'RabbitMQ',
    description: 'Prefetch limits, dead-letter exchanges, idempotent consumers, and ack/nack safety.',
    filePatterns: '*queue*, *consumer*, *worker*, *mq*',
    detectionKeywords: 'amqplib, channel.consume, channel.prefetch, channel.ack, channel.nack',
  },
  {
    name: 'Redis',
    description: 'TTL policies, key namespacing, atomic Lua scripts, and avoiding blocking KEYS commands.',
    filePatterns: '*cache*, *redis*, *session*',
    detectionKeywords: 'ioredis, createClient, redis.get, redis.set, hset, zadd',
  },
  {
    name: 'GraphQL',
    description: 'DataLoader batching, N+1 resolver prevention, depth limits, and authorization directives.',
    filePatterns: '*.graphql, *.gql, *resolver*',
    detectionKeywords: 'GraphQLObjectType, ApolloServer, DataLoader, @Resolver, gql`',
  },
];

export const BrainTechModal = ({
  open,
  editingTech,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [filePatternsText, setFilePatternsText] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    if (editingTech) {
      setName(editingTech.name);
      setDescription(editingTech.description);
      setFilePatternsText(editingTech.filePatterns.join(', '));
      setKeywordsText(editingTech.detectionKeywords.join(', '));
    } else {
      setName('');
      setDescription('');
      setFilePatternsText('');
      setKeywordsText('');
    }
    setError(null);
  }, [open, editingTech]);

  if (!open) return null;

  const parseCommaList = (raw) =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Technology name is required.');
      return;
    }
    const filePatterns = parseCommaList(filePatternsText);
    const detectionKeywords = parseCommaList(keywordsText);
    if (filePatterns.length === 0 && detectionKeywords.length === 0) {
      setError('Add at least one file pattern or detection keyword so scans know when to activate this Brain.');
      return;
    }
    onSave({
      name: name.trim(),
      description: description.trim(),
      filePatterns,
      detectionKeywords,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="brain-tech-modal-title"
    >
      <div className="bg-base-100 text-base-content border border-base-300 rounded-box shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-base-300 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-primary" />
            <h2 id="brain-tech-modal-title" className="text-base font-bold">
              {editingTech ? `Edit ${editingTech.name} Memory` : 'Add Custom Technology to Brain'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close technology modal"
            className="btn btn-ghost btn-xs btn-square"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {!editingTech && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-base-content/65">Quick templates</p>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_STACKS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      setName(preset.name);
                      setDescription(preset.description);
                      setFilePatternsText(preset.filePatterns);
                      setKeywordsText(preset.detectionKeywords);
                      setError(null);
                    }}
                    className="btn btn-xs btn-outline border-base-300 hover:btn-primary font-medium"
                  >
                    + {preset.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="form-control">
            <label className="label py-1" htmlFor="brain-tech-name">
              <span className="label-text text-xs font-semibold">Technology Name</span>
            </label>
            <input
              id="brain-tech-name"
              data-testid="brain-tech-name-input"
              type="text"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., RabbitMQ, MongoDB, Prisma, Docker"
              className="input input-bordered input-sm w-full"
            />
          </div>

          <div className="form-control">
            <label className="label py-1" htmlFor="brain-tech-desc">
              <span className="label-text text-xs font-semibold">Focus &amp; Review Scope</span>
            </label>
            <textarea
              id="brain-tech-desc"
              rows={2}
              maxLength={400}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What architecture or performance concerns should this Brain check?"
              className="textarea textarea-bordered textarea-sm w-full leading-relaxed"
            />
          </div>

          <div className="form-control">
            <label className="label py-1" htmlFor="brain-tech-patterns">
              <span className="label-text text-xs font-semibold">File Patterns (comma-separated)</span>
            </label>
            <input
              id="brain-tech-patterns"
              data-testid="brain-tech-patterns-input"
              type="text"
              value={filePatternsText}
              onChange={(e) => setFilePatternsText(e.target.value)}
              placeholder="e.g., *consumer*, *queue*, *.sql, *dao*"
              className="input input-bordered input-sm w-full font-mono text-xs"
            />
          </div>

          <div className="form-control">
            <label className="label py-1" htmlFor="brain-tech-keywords">
              <span className="label-text text-xs font-semibold">Code Detection Keywords (comma-separated)</span>
            </label>
            <input
              id="brain-tech-keywords"
              data-testid="brain-tech-keywords-input"
              type="text"
              value={keywordsText}
              onChange={(e) => setKeywordsText(e.target.value)}
              placeholder="e.g., amqplib, channel.consume, channel.prefetch"
              className="input input-bordered input-sm w-full font-mono text-xs"
            />
            <span className="text-[11px] text-base-content/55 mt-1">
              Scans auto-activate this Technology Brain whenever matching files or keywords are detected.
            </span>
          </div>

          {error && (
            <div className="alert alert-error alert-soft text-xs py-2 px-3">{error}</div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-base-300">
            <button type="button" onClick={onClose} className="btn btn-ghost btn-sm">
              Cancel
            </button>
            <button
              type="submit"
              data-testid="brain-tech-save-btn"
              className="btn btn-primary btn-sm"
            >
              {editingTech ? 'Save Changes' : 'Add Technology'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
