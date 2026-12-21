-- Append-only audit trail for mutating API requests.
-- Idempotent: safe to re-run.
CREATE TABLE IF NOT EXISTS "audit_logs" (
  "id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor_id" TEXT,
  "actor_name" TEXT,
  "actor_email" TEXT,
  "actor_roles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "action" TEXT NOT NULL,
  "module" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "path" TEXT NOT NULL,
  "route_pattern" TEXT,
  "entity_id" TEXT,
  "status_code" INTEGER NOT NULL,
  "success" BOOLEAN NOT NULL,
  "error_message" TEXT,
  "request_payload" JSONB,
  "query_params" JSONB,
  "ip_address" TEXT,
  "user_agent" TEXT,
  "duration_ms" INTEGER,

  CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "audit_logs_created_at_idx" ON "audit_logs"("created_at" DESC);
CREATE INDEX IF NOT EXISTS "audit_logs_actor_id_created_at_idx" ON "audit_logs"("actor_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "audit_logs_module_created_at_idx" ON "audit_logs"("module", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "audit_logs_status_code_created_at_idx" ON "audit_logs"("status_code", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "audit_logs_entity_id_idx" ON "audit_logs"("entity_id");
