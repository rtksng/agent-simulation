-- Optional: enables vector search for semantic memories when the pgvector extension is installed.
-- Apply manually after `prisma db push`:  psql "$DATABASE_URL" -f prisma/sql/pgvector.sql
-- Then set MEMORY_VECTOR_BACKEND=pgvector.
CREATE EXTENSION IF NOT EXISTS vector;
ALTER TABLE "MemoryRecord" ADD COLUMN IF NOT EXISTS embedding_vec vector(384);
CREATE INDEX IF NOT EXISTS memory_embedding_hnsw ON "MemoryRecord" USING hnsw (embedding_vec vector_cosine_ops);
