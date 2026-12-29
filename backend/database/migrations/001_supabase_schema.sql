-- ============================================================================
-- Main Supabase PostgreSQL Schema for AI Code Reviewer (KRALearning)
-- ============================================================================
-- Complements `002_pgvector_rag.sql` (`rag_document_chunks`).
-- Uses Row Level Security (RLS) so browser anon keys cannot read backend tables,
-- while the Node.js backend (connecting via `SUPABASE_DB_URL` / `PGVECTOR_URL`)
-- operates with full privileges.

CREATE TABLE IF NOT EXISTS repositories (
  id                     VARCHAR(128) PRIMARY KEY,
  org_id                 VARCHAR(128) NOT NULL DEFAULT 'default-org',
  full_name              VARCHAR(256) NOT NULL UNIQUE,
  default_branch         VARCHAR(128) NOT NULL DEFAULT 'main',
  language               VARCHAR(64)  NOT NULL DEFAULT 'TypeScript',
  quality_threshold      INT          NOT NULL DEFAULT 80,
  auto_review            BOOLEAN      NOT NULL DEFAULT TRUE,
  status                 VARCHAR(32)  NOT NULL DEFAULT 'connected',
  created_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pull_requests (
  id                     VARCHAR(128) PRIMARY KEY,
  repo_id                VARCHAR(128) NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  pr_number              INT          NOT NULL,
  title                  TEXT         NOT NULL,
  author                 VARCHAR(128) NOT NULL,
  source_branch          VARCHAR(128) NOT NULL,
  target_branch          VARCHAR(128) NOT NULL DEFAULT 'main',
  quality_score          INT          NOT NULL DEFAULT 0,
  review_status          VARCHAR(32)  NOT NULL DEFAULT 'pending',
  ai_summary             TEXT         NOT NULL DEFAULT '',
  created_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS review_findings (
  id                     VARCHAR(128) PRIMARY KEY,
  pr_id                  VARCHAR(128) NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  repo_id                VARCHAR(128) NOT NULL,
  severity               VARCHAR(32)  NOT NULL,
  category               VARCHAR(64)  NOT NULL,
  title                  TEXT         NOT NULL,
  description            TEXT         NOT NULL,
  file_path              VARCHAR(512) NOT NULL,
  line_number            INT,
  status                 VARCHAR(32)  NOT NULL DEFAULT 'open',
  source                 VARCHAR(32)  NOT NULL DEFAULT 'static_analysis',
  created_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Durable JSON snapshot store used by `SupabasePgStorageAdapter` in `durableMemoryStore.js`
-- (persists Cross-Model Memory Capsules, Decision Ledgers, Branch Schedules, and Key Cooldowns)
CREATE TABLE IF NOT EXISTS app_kv_snapshots (
  store_key              VARCHAR(128) PRIMARY KEY,
  payload                JSONB        NOT NULL,
  updated_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pull_requests_repo_id ON pull_requests (repo_id);
CREATE INDEX IF NOT EXISTS idx_review_findings_pr_id ON review_findings (pr_id);

-- TECHNOLOGY: PostgreSQL Row Level Security (RLS)
-- USE: Denies direct browser/anon REST access to all backend tables by default,
--      while the Node.js backend (connecting over `SUPABASE_DB_URL` as `postgres`)
--      bypasses RLS securely on the server side.
ALTER TABLE repositories ENABLE ROW LEVEL SECURITY;
ALTER TABLE pull_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_kv_snapshots ENABLE ROW LEVEL SECURITY;
