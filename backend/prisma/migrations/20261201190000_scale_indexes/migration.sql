-- Remove 3 indices duplicados de colunas que ja possuem constraint UNIQUE
DROP INDEX IF EXISTS "User_googleId_idx";
DROP INDEX IF EXISTS "Post_publicSlug_idx";
DROP INDEX IF EXISTS "AccessRequest_userId_idx";

-- Indices compostos e unicos de escala (Bloco 4.3)
CREATE INDEX IF NOT EXISTS "Asset_brandId_createdAt_idx" ON "Asset"("brandId", "createdAt");
CREATE INDEX IF NOT EXISTS "Notification_userId_read_createdAt_idx" ON "Notification"("userId", "read", "createdAt");
CREATE INDEX IF NOT EXISTS "Post_brandId_createdAt_idx" ON "Post"("brandId", "createdAt");
CREATE INDEX IF NOT EXISTS "Post_brandId_status_idx" ON "Post"("brandId", "status");
CREATE INDEX IF NOT EXISTS "Folder_brandId_type_idx" ON "Folder"("brandId", "type");
CREATE INDEX IF NOT EXISTS "GenerationRun_sessionId_idx" ON "GenerationRun"("sessionId");
CREATE UNIQUE INDEX IF NOT EXISTS "slides_post_id_position_key" ON "slides"("post_id", "position");

-- Indice funcional para lookup de Post por content->>'sessionId'
CREATE INDEX IF NOT EXISTS "Post_content_sessionId_idx" ON "Post" ((content->>'sessionId'));
