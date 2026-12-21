-- CreateTable
CREATE TABLE "ai_conversations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "room_key" VARCHAR(80) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "topic_scope" VARCHAR(50) NOT NULL DEFAULT 'system',
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "author_type" VARCHAR(20) NOT NULL,
    "user_id" UUID,
    "message_type" VARCHAR(30) DEFAULT 'discussion',
    "content" TEXT NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "intake_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "channel" VARCHAR(20) NOT NULL,
    "external_id" VARCHAR(150),
    "content" TEXT NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
    "parsed_data" JSONB,
    "created_by" UUID,
    "reviewed_by" UUID,
    "received_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(6),

    CONSTRAINT "intake_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "research_topics" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" VARCHAR(250) NOT NULL,
    "query" VARCHAR(500) NOT NULL,
    "cadence_hours" INTEGER NOT NULL DEFAULT 6,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "next_run_at" TIMESTAMPTZ(6),
    "last_run_at" TIMESTAMPTZ(6),
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "research_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "topic_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "summary" TEXT,
    "sources" JSONB,
    "error_message" TEXT,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "research_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_conversations_room_key_key" ON "ai_conversations"("room_key");

-- CreateIndex
CREATE INDEX "idx_ai_conversations_updated" ON "ai_conversations"("updated_at" DESC);

-- CreateIndex
CREATE INDEX "idx_ai_messages_conversation" ON "ai_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_intake_status_received" ON "intake_records"("status", "received_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "uq_intake_channel_external" ON "intake_records"("channel", "external_id");

-- CreateIndex
CREATE INDEX "idx_research_topics_due" ON "research_topics"("is_active", "next_run_at");

-- CreateIndex
CREATE INDEX "idx_research_runs_topic" ON "research_runs"("topic_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "idx_research_runs_status" ON "research_runs"("status", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "research_runs" ADD CONSTRAINT "research_runs_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "research_topics"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Start continuous system-focused research with modest daily cadence.
INSERT INTO "research_topics" ("title", "query", "cadence_hours", "is_active", "next_run_at")
VALUES
  ('صيانة النظام', 'أفضل ممارسات صيانة تطبيقات Next.js وPostgreSQL ومراقبة الأعطال', 24, true, CURRENT_TIMESTAMP),
  ('تحسين إدارة المخزون', 'تقليل أخطاء إدخال المخزون وتتبع الدفعات والصلاحية في أنظمة الصيدليات', 24, true, CURRENT_TIMESTAMP),
  ('تطوير سير العمل', 'تحسين سير العمل الرقمي في الصيدليات وإدارة الموردين والمخزون', 24, true, CURRENT_TIMESTAMP);
