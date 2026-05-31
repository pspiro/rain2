-- Initial schema for the freelancer invoicing system (system-design.md §4 / openapi.yaml).
-- gen_random_uuid() is built into PostgreSQL 13+ core (no extension required).

CREATE TABLE "freelancer" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "api_key_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "freelancer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "client" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "freelancer_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "api_key_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "client_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "project" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "freelancer_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "date_started" DATE,
    "estimated_amount" DECIMAL(18,2),
    "not_to_exceed_amount" DECIMAL(18,2),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "project_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "invoice" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "invoice_date" DATE NOT NULL,
    "tax_rate" DECIMAL(6,4) NOT NULL DEFAULT 0,
    "line_items" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "invoice_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "provider_event_id" TEXT NOT NULL,
    "tx_hash" TEXT,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "reconciliation_cursor" (
    "provider" TEXT NOT NULL,
    "last_run" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "reconciliation_cursor_pkey" PRIMARY KEY ("provider")
);

-- Indexes & unique constraints
CREATE UNIQUE INDEX "freelancer_email_key" ON "freelancer"("email");
CREATE UNIQUE INDEX "client_email_key" ON "client"("email");
CREATE INDEX "client_freelancer_id_idx" ON "client"("freelancer_id");
CREATE INDEX "project_freelancer_id_idx" ON "project"("freelancer_id");
CREATE INDEX "project_client_id_idx" ON "project"("client_id");
CREATE INDEX "invoice_project_id_idx" ON "invoice"("project_id");
CREATE UNIQUE INDEX "payment_provider_event_id_key" ON "payment"("provider_event_id");
CREATE INDEX "payment_project_id_idx" ON "payment"("project_id");

-- Foreign keys
ALTER TABLE "client" ADD CONSTRAINT "client_freelancer_id_fkey" FOREIGN KEY ("freelancer_id") REFERENCES "freelancer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project" ADD CONSTRAINT "project_freelancer_id_fkey" FOREIGN KEY ("freelancer_id") REFERENCES "freelancer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project" ADD CONSTRAINT "project_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payment" ADD CONSTRAINT "payment_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
