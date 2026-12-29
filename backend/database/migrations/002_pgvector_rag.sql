-- ============================================================================
-- Free Open-Source PostgreSQL + pgvector Schema for Enterprise Hybrid RAG
-- ============================================================================
-- Pairs with `docker-compose.yml` (profile: `pgvector-rag`, image: `pgvector/pgvector:pg16`).
-- Demonstrates:
-- 1. Dense vector storage (`VECTOR(128)` for local embeddings or `VECTOR(768)` for Gemini `text-embedding-004`)
-- 2. HNSW approximate nearest-neighbor index for low-latency cosine similarity search
-- 3. GIN full-text index (`tsvector`) for Hybrid Search (Vector + BM25/FTS via RRF)
-- 4. Multi-tenant & RBAC pre-filtering columns (`org_id`, `repo_id`, `allowed_roles`)

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS rag_document_chunks (
  chunk_id        VARCHAR(64) PRIMARY KEY,
  org_id          VARCHAR(128) NOT NULL,
  repo_id         VARCHAR(256) NOT NULL,
  doc_id          VARCHAR(256) NOT NULL,
  file_path       VARCHAR(512) NOT NULL,
  start_line      INT NOT NULL,
  end_line        INT NOT NULL,
  allowed_roles   TEXT[] NOT NULL DEFAULT ARRAY['Admin', 'Lead Reviewer', 'Developer', 'Viewer'],
  content         TEXT NOT NULL,
  embedding       VECTOR(128) NOT NULL,
  fts_document    TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', file_path || ' ' || content)) STORED,
  indexed_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tenant + repo pre-filter B-Tree index
CREATE INDEX IF NOT EXISTS idx_rag_chunks_org_repo
  ON rag_document_chunks (org_id, repo_id);

-- HNSW cosine similarity index for fast vector retrieval
CREATE INDEX IF NOT EXISTS idx_rag_chunks_embedding_hnsw
  ON rag_document_chunks USING hnsw (embedding vector_cosine_ops);

-- GIN full-text index for hybrid keyword matching
CREATE INDEX IF NOT EXISTS idx_rag_chunks_fts_gin
  ON rag_document_chunks USING GIN (fts_document);
