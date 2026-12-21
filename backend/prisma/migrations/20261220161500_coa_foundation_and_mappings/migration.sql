-- AlterTable
ALTER TABLE "chart_of_accounts" ADD COLUMN     "account_sub_type" TEXT;

-- CreateTable
CREATE TABLE "coa_mappings" (
    "id" TEXT NOT NULL,
    "mapping_key" TEXT NOT NULL,
    "scope_key" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "branch_id" TEXT,
    "coa_id" TEXT NOT NULL,
    "allowed_account_types" TEXT[],
    "is_system" BOOLEAN NOT NULL DEFAULT true,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coa_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "coa_mappings_module_idx" ON "coa_mappings"("module");

-- CreateIndex
CREATE INDEX "coa_mappings_branch_id_idx" ON "coa_mappings"("branch_id");

-- CreateIndex
CREATE INDEX "coa_mappings_coa_id_idx" ON "coa_mappings"("coa_id");

-- CreateIndex
CREATE UNIQUE INDEX "coa_mappings_mapping_key_scope_key_key" ON "coa_mappings"("mapping_key", "scope_key");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_reference_type_reference_id_key" ON "journal_entries"("reference_type", "reference_id");

-- AddForeignKey
ALTER TABLE "coa_mappings" ADD CONSTRAINT "coa_mappings_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coa_mappings" ADD CONSTRAINT "coa_mappings_coa_id_fkey" FOREIGN KEY ("coa_id") REFERENCES "chart_of_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "chart_of_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

