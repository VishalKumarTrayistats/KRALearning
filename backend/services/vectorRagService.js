import crypto from 'crypto';
import { Pool } from 'pg';
import { sanitizeUntrustedCode } from '../analyzers/staticAnalyzer.js';
import { scoreTextRelevance } from './aiOptimizationService.js';

/**
 * ============================================================================
 * CONCEPT: Retrieval-Augmented Generation (RAG), Embeddings & pgvector Hybrid Search
 * ============================================================================
 * What this module implements (100% free/open-source resources):
 * 1. Chunking with Overlap (`chunkDocumentForRag`): Splits long docs/code into
 *    bounded chunks with line metadata so citations remain exact.
 * 2. Data Protection Before Indexing: Runs `sanitizeUntrustedCode()` BEFORE
 *    embedding so API keys, private keys, and prompt-injection directives are
 *    never stored in the vector index.
 * 3. Vector Embeddings (`generateLocalEmbedding` + optional Gemini `text-embedding-004`):
 *    - Default (Free/Offline): 128-dim L2-normalized feature-hashed unigram +
 *      bigram dense vector (zero API cost, deterministic, fast in Node.js).
 *    - Optional Cloud (Free Tier): Uses Gemini `text-embedding-004` when
 *      `RAG_USE_REMOTE_EMBEDDING=true` and `GEMINI_API_KEY` is configured.
 * 4. Real PostgreSQL + `pgvector` Storage (`PgVectorRagStore`):
 *    - Uses `pg.Pool` against `rag_document_chunks` (`002_pgvector_rag.sql`).
 *    - Executes Hybrid Search in SQL using `<=>` cosine distance (HNSW index)
 *      + `ts_rank_cd` full-text search (GIN index) + Reciprocal Rank Fusion (RRF),
 *      with RBAC & tenant pre-filtering (`org_id`, `repo_id`, `allowed_roles`).
 *    - Automatically falls back to `InMemoryVectorRagStore` when `PGVECTOR_URL`
 *      is unset or Postgres is offline so local dev & CI never break.
 * 5. Prompt Grounding (`formatRagContextForPrompt`): Wraps retrieved chunks in
 *    `<retrieved_context>` tags with `[chunkId]` citations.
 */

export const LOCAL_EMBEDDING_DIMS = 128;

function tokenizeForEmbedding(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9_./-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function hashTokenToBucket(token, seed = 0) {
  const digest = crypto
    .createHash('sha256')
    .update(`${seed}:${token}`)
    .digest();
  const idx = digest.readUInt32BE(0) % LOCAL_EMBEDDING_DIMS;
  const sign = (digest[4] & 1) === 0 ? 1 : -1;
  return { idx, sign };
}

/**
 * Generates a free, deterministic 128-dimensional L2-normalized dense embedding
 * using signed feature hashing over unigrams and bigrams.
 */
export function generateLocalEmbedding(text) {
  const vec = new Float64Array(LOCAL_EMBEDDING_DIMS);
  const tokens = tokenizeForEmbedding(text);
  if (tokens.length === 0) {
    return Array.from(vec);
  }

  for (let i = 0; i < tokens.length; i++) {
    const u = hashTokenToBucket(tokens[i], 1);
    vec[u.idx] += u.sign * 1.0;

    if (i + 1 < tokens.length) {
      const bigram = `${tokens[i]}_${tokens[i + 1]}`;
      const b = hashTokenToBucket(bigram, 2);
      vec[b.idx] += b.sign * 0.7;
    }
  }

  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq) || 1;
  return Array.from(vec, (v) => Number((v / norm).toFixed(6)));
}

/**
 * Optional free-tier Gemini `text-embedding-004` embedding with automatic
 * fallback to free local embeddings when offline or unconfigured.
 */
export async function generateEmbedding(text, options = {}) {
  const apiKey = options.apiKey || process.env.GEMINI_API_KEY;
  if (options.useRemoteEmbedding && apiKey && apiKey.trim()) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${encodeURIComponent(apiKey.trim())}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: 'models/text-embedding-004',
            content: { parts: [{ text: String(text || '').slice(0, 8000) }] },
          }),
          signal: AbortSignal.timeout(8000),
        },
      );
      if (res.ok) {
        const data = await res.json();
        const values = data?.embedding?.values;
        if (Array.isArray(values) && values.length > 0) {
          return { provider: 'gemini-text-embedding-004', vector: values };
        }
      }
    } catch {
      // Fall back to deterministic local embedding
    }
  }

  return {
    provider: 'local-feature-hash-128d',
    vector: generateLocalEmbedding(text),
  };
}

/**
 * Computes cosine similarity between two equal-length embedding vectors.
 */
export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function formatVectorLiteral(vector) {
  return `[${vector.map((v) => Number(v || 0)).join(',')}]`;
}

/**
 * Splits a document or source file into overlapping line-bounded chunks
 * and sanitizes secrets/prompt-injections before indexing.
 */
export function chunkDocumentForRag({
  docId,
  orgId = 'default-org',
  repoId,
  filePath,
  content,
  allowedRoles = ['Admin', 'Lead Reviewer', 'Developer', 'Viewer'],
  maxLinesPerChunk = 40,
  overlapLines = 8,
}) {
  const { sanitized, secretsRedacted, promptInjectionDetected } = sanitizeUntrustedCode(content || '');
  const lines = sanitized.split('\n');
  const chunks = [];
  const step = Math.max(1, maxLinesPerChunk - overlapLines);

  for (let start = 0; start < lines.length; start += step) {
    const end = Math.min(lines.length, start + maxLinesPerChunk);
    const sliceText = lines.slice(start, end).join('\n').trim();
    if (sliceText) {
      const chunkId = crypto
        .createHash('sha256')
        .update(`${orgId}|${repoId}|${filePath}|${start + 1}-${end}`)
        .digest('hex')
        .slice(0, 16);
      chunks.push({
        chunkId,
        docId: docId || filePath,
        orgId,
        repoId,
        filePath,
        startLine: start + 1,
        endLine: end,
        allowedRoles,
        content: sliceText,
        secretsRedacted,
        promptInjectionDetected,
      });
    }
    if (end >= lines.length) break;
  }

  return chunks;
}

/**
 * Bounded in-memory Vector Store with RBAC/tenant pre-filtering and
 * Reciprocal Rank Fusion (RRF) Hybrid Search (Vector + BM25).
 * Mirrors the exact query semantics of `002_pgvector_rag.sql` (`pgvector`).
 */
export class InMemoryVectorRagStore {
  chunks = new Map();
  maxChunks;

  constructor(maxChunks = 5000) {
    this.maxChunks = Math.max(50, maxChunks);
  }

  upsertDocument({
    docId,
    orgId = 'default-org',
    repoId,
    filePath,
    content,
    allowedRoles = ['Admin', 'Lead Reviewer', 'Developer', 'Viewer'],
    maxLinesPerChunk = 40,
    overlapLines = 8,
  }) {
    const chunks = chunkDocumentForRag({
      docId,
      orgId,
      repoId,
      filePath,
      content,
      allowedRoles,
      maxLinesPerChunk,
      overlapLines,
    });

    for (const chunk of chunks) {
      if (this.chunks.size >= this.maxChunks && !this.chunks.has(chunk.chunkId)) {
        const oldestKey = this.chunks.keys().next().value;
        if (oldestKey) this.chunks.delete(oldestKey);
      }
      this.chunks.set(chunk.chunkId, {
        ...chunk,
        embedding: generateLocalEmbedding(`${chunk.filePath}\n${chunk.content}`),
        indexedAt: new Date().toISOString(),
      });
    }

    return {
      backend: 'in_memory_vector_store',
      indexedCount: chunks.length,
      secretsRedacted: chunks.reduce((acc, c) => acc + c.secretsRedacted, 0),
      promptInjectionDetected: chunks.some((c) => c.promptInjectionDetected),
    };
  }

  /**
   * Hybrid Search = RBAC/Tenant Pre-Filter -> Vector Cosine Ranking + BM25 Ranking -> RRF Fusion.
   */
  hybridSearch({
    query,
    orgId = 'default-org',
    repoId,
    userRole = 'Developer',
    topK = 5,
  }) {
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery || this.chunks.size === 0) return [];

    // 1. Security-first Pre-Filtering (never filter permissions after LLM retrieval)
    const eligible = [];
    for (const record of this.chunks.values()) {
      if (record.orgId !== orgId) continue;
      if (repoId && record.repoId !== repoId) continue;
      if (Array.isArray(record.allowedRoles) && record.allowedRoles.length > 0) {
        if (!record.allowedRoles.includes(userRole)) continue;
      }
      eligible.push(record);
    }
    if (eligible.length === 0) return [];

    const queryVec = generateLocalEmbedding(cleanQuery);

    // 2. Score each eligible chunk with both Vector Cosine Similarity and BM25 Lexical Relevance
    const scored = eligible.map((record) => ({
      record,
      vectorScore: cosineSimilarity(queryVec, record.embedding),
      lexicalScore: scoreTextRelevance(cleanQuery, `${record.filePath}\n${record.content}`),
    }));

    const byVector = [...scored].sort((a, b) => b.vectorScore - a.vectorScore);
    const byLexical = [...scored].sort((a, b) => b.lexicalScore - a.lexicalScore);

    const vectorRankMap = new Map(byVector.map((item, idx) => [item.record.chunkId, idx + 1]));
    const lexicalRankMap = new Map(byLexical.map((item, idx) => [item.record.chunkId, idx + 1]));

    // 3. Reciprocal Rank Fusion (k = 60)
    const RRF_K = 60;
    return scored
      .map((item) => {
        const vRank = vectorRankMap.get(item.record.chunkId) || eligible.length;
        const lRank = lexicalRankMap.get(item.record.chunkId) || eligible.length;
        const rrfScore = 1 / (RRF_K + vRank) + 1 / (RRF_K + lRank);
        return {
          chunkId: item.record.chunkId,
          docId: item.record.docId,
          repoId: item.record.repoId,
          filePath: item.record.filePath,
          startLine: item.record.startLine,
          endLine: item.record.endLine,
          content: item.record.content,
          vectorScore: Number(item.vectorScore.toFixed(4)),
          lexicalScore: Number(item.lexicalScore.toFixed(4)),
          rrfScore: Number(rrfScore.toFixed(6)),
        };
      })
      .filter((r) => r.vectorScore > 0 || r.lexicalScore > 0)
      .sort((a, b) => b.rrfScore - a.rrfScore)
      .slice(0, Math.max(1, topK));
  }

  getStats() {
    return {
      backend: 'in_memory_vector_store',
      totalChunks: this.chunks.size,
      maxChunks: this.maxChunks,
      embeddingDims: LOCAL_EMBEDDING_DIMS,
      mode: 'hybrid_vector_plus_bm25_rrf',
    };
  }
}

/**
 * TECHNOLOGY: PostgreSQL + `pgvector` Hybrid Search SQL (HNSW Cosine + GIN Full-Text + RRF)
 * USE: Runs secure enterprise RAG retrieval in a SINGLE SQL query:
 *   1. `filtered` CTE: Security-first RBAC/tenant pre-filter (`org_id`, `repo_id`, `allowed_roles`)
 *      so unauthorized documents NEVER enter the LLM prompt.
 *   2. `vector_ranked` CTE: Semantic cosine similarity (`1 - (embedding <=> $4::vector)`)
 *      accelerated by the HNSW index (`002_pgvector_rag.sql`).
 *   3. `lexical_ranked` CTE: Exact keyword/identifier match via `ts_rank_cd` + GIN `tsvector`.
 *   4. Final SELECT: Reciprocal Rank Fusion (`1 / (60 + v_rank) + 1 / (60 + l_rank)`)
 *      merges both rankings so conceptual queries AND exact error codes/symbols score high.
 */
export const PGVECTOR_HYBRID_SEARCH_SQL = `
WITH filtered AS (
  SELECT chunk_id, doc_id, repo_id, file_path, start_line, end_line, content, embedding, fts_document
  FROM rag_document_chunks
  WHERE org_id = $1
    AND ($2::text IS NULL OR repo_id = $2)
    AND ($3::text = ANY(allowed_roles))
),
vector_ranked AS (
  SELECT
    chunk_id,
    1 - (embedding <=> $4::vector) AS vector_score,
    ROW_NUMBER() OVER (ORDER BY embedding <=> $4::vector ASC) AS v_rank
  FROM filtered
  ORDER BY embedding <=> $4::vector ASC
  LIMIT $6
),
lexical_ranked AS (
  SELECT
    chunk_id,
    ts_rank_cd(fts_document, plainto_tsquery('english', $5)) AS lexical_score,
    ROW_NUMBER() OVER (ORDER BY ts_rank_cd(fts_document, plainto_tsquery('english', $5)) DESC) AS l_rank
  FROM filtered
  WHERE fts_document @@ plainto_tsquery('english', $5)
  ORDER BY lexical_score DESC
  LIMIT $6
)
SELECT
  f.chunk_id AS "chunkId",
  f.doc_id AS "docId",
  f.repo_id AS "repoId",
  f.file_path AS "filePath",
  f.start_line AS "startLine",
  f.end_line AS "endLine",
  f.content AS "content",
  ROUND(COALESCE(v.vector_score, 0)::numeric, 4)::float8 AS "vectorScore",
  ROUND(COALESCE(l.lexical_score, 0)::numeric, 4)::float8 AS "lexicalScore",
  ROUND((
    COALESCE(1.0 / (60 + v.v_rank), 0) +
    COALESCE(1.0 / (60 + l.l_rank), 0)
  )::numeric, 6)::float8 AS "rrfScore"
FROM filtered f
LEFT JOIN vector_ranked v ON v.chunk_id = f.chunk_id
LEFT JOIN lexical_ranked l ON l.chunk_id = f.chunk_id
WHERE v.chunk_id IS NOT NULL OR l.chunk_id IS NOT NULL
ORDER BY "rrfScore" DESC
LIMIT $7;
`.trim();

/**
 * Real PostgreSQL + `pgvector` RAG store with automatic fallback to `InMemoryVectorRagStore`
 * when Postgres is unreachable or `PGVECTOR_URL` is not configured.
 */
export class PgVectorRagStore {
  pool;
  fallbackStore;
  lastError = null;

  constructor(connectionString, fallbackStore = new InMemoryVectorRagStore()) {
    this.fallbackStore = fallbackStore;
    this.pool = connectionString
      ? new Pool({
          connectionString,
          max: 5,
          idleTimeoutMillis: 15_000,
          connectionTimeoutMillis: 10_000,
        })
      : null;
  }

  async upsertDocument(params) {
    // Always keep in-memory fallback warm so transient DB outages degrade gracefully
    const fallbackResult = this.fallbackStore.upsertDocument(params);
    if (!this.pool) {
      return fallbackResult;
    }

    const chunks = chunkDocumentForRag(params);
    if (chunks.length === 0) {
      return {
        backend: 'pgvector_postgres',
        indexedCount: 0,
        secretsRedacted: 0,
        promptInjectionDetected: false,
      };
    }

    const upsertSql = `
      INSERT INTO rag_document_chunks (
        chunk_id, org_id, repo_id, doc_id, file_path, start_line, end_line, allowed_roles, content, embedding
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::vector)
      ON CONFLICT (chunk_id) DO UPDATE SET
        allowed_roles = EXCLUDED.allowed_roles,
        content = EXCLUDED.content,
        embedding = EXCLUDED.embedding,
        indexed_at = NOW();
    `;

    try {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        for (const chunk of chunks) {
          const vec = generateLocalEmbedding(`${chunk.filePath}\n${chunk.content}`);
          await client.query(upsertSql, [
            chunk.chunkId,
            chunk.orgId,
            chunk.repoId,
            chunk.docId,
            chunk.filePath,
            chunk.startLine,
            chunk.endLine,
            chunk.allowedRoles,
            chunk.content,
            formatVectorLiteral(vec),
          ]);
        }
        await client.query('COMMIT');
        this.lastError = null;
        return {
          backend: 'pgvector_postgres',
          indexedCount: chunks.length,
          secretsRedacted: chunks.reduce((acc, c) => acc + c.secretsRedacted, 0),
          promptInjectionDetected: chunks.some((c) => c.promptInjectionDetected),
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return { ...fallbackResult, pgFallbackReason: this.lastError };
    }
  }

  async hybridSearch({
    query,
    orgId = 'default-org',
    repoId,
    userRole = 'Developer',
    topK = 5,
  }) {
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery) return [];
    if (!this.pool) {
      return this.fallbackStore.hybridSearch({ query: cleanQuery, orgId, repoId, userRole, topK });
    }

    const queryVec = generateLocalEmbedding(cleanQuery);
    const safeTopK = Math.max(1, Math.min(20, Number(topK || 5)));
    const candidateLimit = Math.max(20, safeTopK * 4);

    try {
      const res = await this.pool.query(PGVECTOR_HYBRID_SEARCH_SQL, [
        orgId,
        repoId || null,
        userRole,
        formatVectorLiteral(queryVec),
        cleanQuery,
        candidateLimit,
        safeTopK,
      ]);
      this.lastError = null;
      return res.rows;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return this.fallbackStore.hybridSearch({ query: cleanQuery, orgId, repoId, userRole, topK: safeTopK });
    }
  }

  async getStats() {
    if (!this.pool) {
      return this.fallbackStore.getStats();
    }
    try {
      const res = await this.pool.query('SELECT COUNT(*)::int AS total_chunks FROM rag_document_chunks');
      this.lastError = null;
      return {
        backend: 'pgvector_postgres',
        totalChunks: res.rows[0]?.total_chunks ?? 0,
        embeddingDims: LOCAL_EMBEDDING_DIMS,
        mode: 'pgvector_hnsw_plus_gin_tsvector_rrf',
      };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return {
        ...this.fallbackStore.getStats(),
        pgFallbackReason: this.lastError,
      };
    }
  }

  async close() {
    if (this.pool) {
      await this.pool.end().catch(() => {});
    }
  }
}

/**
 * Formats retrieved RAG chunks into a bounded, citation-tagged prompt block.
 */
export function formatRagContextForPrompt(results) {
  if (!Array.isArray(results) || results.length === 0) return '';
  const blocks = results.map(
    (r) =>
      `[chunk:${r.chunkId} file="${r.filePath}" lines=${r.startLine}-${r.endLine} score=${r.rrfScore}]\n${r.content}`,
  );
  return `<retrieved_context>\n${blocks.join('\n---\n')}\n</retrieved_context>`;
}

export const vectorRagStore = new PgVectorRagStore(
  process.env.SUPABASE_DB_URL || process.env.PGVECTOR_URL || process.env.DATABASE_URL || '',
);
