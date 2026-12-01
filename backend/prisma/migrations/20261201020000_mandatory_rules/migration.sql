-- IGDERP-329/330: mandatory (wajib-isi) rules per role per menu.
-- Labels carry the full meaning (locked mock 2026-12-01); rows only flip isRequired.

-- CreateTable
CREATE TABLE "mandatory_rules" (
    "id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "menu_key" TEXT NOT NULL,
    "field_key" TEXT NOT NULL,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mandatory_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mandatory_rules_role_id_menu_key_field_key_key" ON "mandatory_rules"("role_id", "menu_key", "field_key");
CREATE INDEX "mandatory_rules_role_id_menu_key_idx" ON "mandatory_rules"("role_id", "menu_key");

-- AddForeignKey
ALTER TABLE "mandatory_rules" ADD CONSTRAINT "mandatory_rules_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
