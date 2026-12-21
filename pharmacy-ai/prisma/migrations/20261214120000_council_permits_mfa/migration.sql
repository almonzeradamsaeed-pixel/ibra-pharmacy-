ALTER TABLE "users"
  ADD COLUMN "mfa_secret" TEXT,
  ADD COLUMN "mfa_pending_secret" TEXT,
  ADD COLUMN "mfa_enabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "decision_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "request_key" VARCHAR(120) NOT NULL,
  "request_data" JSONB NOT NULL,
  "verdict" VARCHAR(30) NOT NULL DEFAULT 'pending',
  "approval_id" UUID,
  "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "decision_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "decision_requests_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approvals"("id") ON DELETE SET NULL ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "decision_requests_request_key_key" ON "decision_requests"("request_key");
CREATE UNIQUE INDEX "decision_requests_approval_id_key" ON "decision_requests"("approval_id");
CREATE INDEX "idx_decision_requests_verdict" ON "decision_requests"("verdict", "created_at" DESC);
CREATE TABLE "council_sessions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "question" TEXT NOT NULL,
  "session_context" JSONB,
  "session_constraints" JSONB,
  "candidate_actions" JSONB,
  "activated_agents" JSONB NOT NULL,
  "status" VARCHAR(30) NOT NULL DEFAULT 'debating',
  "created_by" UUID,
  "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "council_sessions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "idx_council_sessions_status" ON "council_sessions"("status", "created_at" DESC);

CREATE TABLE "council_messages" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "session_id" UUID NOT NULL,
  "round" INTEGER NOT NULL,
  "agent_id" VARCHAR(100) NOT NULL,
  "goal" TEXT,
  "analysis" TEXT NOT NULL,
  "evidence" JSONB,
  "confidence" DECIMAL(4,3),
  "objections" JSONB,
  "recommendation" VARCHAR(100),
  "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "council_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "council_messages_round_positive" CHECK ("round" > 0),
  CONSTRAINT "council_messages_confidence_range" CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1)),
  CONSTRAINT "council_messages_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "council_sessions"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "idx_council_messages_session" ON "council_messages"("session_id", "round", "created_at");

CREATE TABLE "council_votes" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "session_id" UUID NOT NULL,
  "round" INTEGER NOT NULL,
  "agent_id" VARCHAR(100) NOT NULL,
  "vote" VARCHAR(100) NOT NULL,
  "reason" TEXT NOT NULL,
  "risk_warning" TEXT,
  "evidence" JSONB,
  "confidence" DECIMAL(4,3),
  "residual_objection" TEXT,
  "evidence_status" VARCHAR(30) NOT NULL DEFAULT 'pending_verification',
  "weight" DECIMAL(5,2) NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "council_votes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "council_votes_round_positive" CHECK ("round" > 0),
  CONSTRAINT "council_votes_confidence_range" CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1)),
  CONSTRAINT "council_votes_weight_positive" CHECK ("weight" > 0),
  CONSTRAINT "council_votes_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "council_sessions"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "uq_council_vote_agent_round" ON "council_votes"("session_id", "round", "agent_id");
CREATE INDEX "idx_council_votes_session" ON "council_votes"("session_id", "round");

CREATE TABLE "council_decisions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "session_id" UUID NOT NULL,
  "packet" JSONB NOT NULL,
  "status" VARCHAR(30) NOT NULL DEFAULT 'pending_human_approval',
  "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "council_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "council_decisions_non_executable" CHECK ("packet"->>'executable' = 'false'),
  CONSTRAINT "council_decisions_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "council_sessions"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "council_decisions_session_id_key" ON "council_decisions"("session_id");
CREATE INDEX "idx_council_decisions_status" ON "council_decisions"("status", "created_at");

CREATE TABLE "execution_permits" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "approval_id" UUID NOT NULL,
  "permit_id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "digest" CHAR(64) NOT NULL,
  "tool" VARCHAR(100) NOT NULL,
  "arguments" JSONB NOT NULL,
  "scope" JSONB NOT NULL,
  "subject" UUID NOT NULL,
  "delegated_to" VARCHAR(100) NOT NULL,
  "signature" TEXT NOT NULL,
  "single_use" BOOLEAN NOT NULL DEFAULT true,
  "status" VARCHAR(20) NOT NULL DEFAULT 'issued',
  "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "consumed_at" TIMESTAMPTZ(6),
  CONSTRAINT "execution_permits_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "execution_permits_status_check" CHECK ("status" IN ('issued','consuming','consumed','expired','revoked','failed')),
  CONSTRAINT "execution_permits_single_use_check" CHECK ("single_use" = true),
  CONSTRAINT "execution_permits_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "execution_permits_approval_id_key" ON "execution_permits"("approval_id");
CREATE UNIQUE INDEX "execution_permits_permit_id_key" ON "execution_permits"("permit_id");
CREATE INDEX "idx_execution_permits_ready" ON "execution_permits"("status", "expires_at");

CREATE TABLE "execution_receipts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "permit_id" UUID NOT NULL,
  "outcome" VARCHAR(20) NOT NULL,
  "result" JSONB,
  "executed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "previous_hash" CHAR(64),
  "current_hash" CHAR(64) NOT NULL,
  "signature" TEXT NOT NULL,
  "anchored_at" TIMESTAMPTZ(6),
  CONSTRAINT "execution_receipts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "execution_receipts_outcome_check" CHECK ("outcome" IN ('success','failure','not_attempted','timeout')),
  CONSTRAINT "execution_receipts_permit_id_fkey" FOREIGN KEY ("permit_id") REFERENCES "execution_permits"("permit_id") ON DELETE RESTRICT ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "execution_receipts_permit_id_key" ON "execution_receipts"("permit_id");
CREATE UNIQUE INDEX "execution_receipts_current_hash_key" ON "execution_receipts"("current_hash");
CREATE INDEX "idx_execution_receipts_time" ON "execution_receipts"("executed_at");

CREATE FUNCTION "reject_execution_receipt_mutation"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'execution_receipts are append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "execution_receipts_immutable"
BEFORE UPDATE OR DELETE ON "execution_receipts"
FOR EACH ROW EXECUTE FUNCTION "reject_execution_receipt_mutation"();
CREATE TABLE "security_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "chain_id" UUID NOT NULL,
  "invocation_id" UUID NOT NULL,
  "event_type" VARCHAR(100) NOT NULL,
  "actor_id" UUID,
  "payload" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "previous_hash" CHAR(64),
  "current_hash" CHAR(64) NOT NULL,
  "signature" TEXT NOT NULL,
  CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "security_events_current_hash_key" ON "security_events"("current_hash");
CREATE INDEX "idx_security_events_chain" ON "security_events"("chain_id", "created_at");
CREATE INDEX "idx_security_events_type" ON "security_events"("event_type", "created_at" DESC);
CREATE FUNCTION "reject_security_event_mutation"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'security_events are append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "security_events_immutable"
BEFORE UPDATE OR DELETE ON "security_events"
FOR EACH ROW EXECUTE FUNCTION "reject_security_event_mutation"();