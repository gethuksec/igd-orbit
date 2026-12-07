-- IGDERP-373: attendance correction requests (presensi koreksi clock in/out).
-- Employee files date + corrected times + reason; manager approve applies
-- the times onto the attendance record, reject closes with a reason.

-- CreateTable attendance_corrections
CREATE TABLE "attendance_corrections" (
    "id" TEXT NOT NULL,
    "attendance_id" TEXT,
    "employee_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "correct_clock_in" TIMESTAMP(3),
    "correct_clock_out" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "photo_url" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requested_by" TEXT NOT NULL,
    "decided_by" TEXT,
    "decided_at" TIMESTAMP(3),
    "reject_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex attendance_corrections.employee_id
CREATE INDEX "attendance_corrections_employee_id_idx" ON "attendance_corrections"("employee_id");

-- CreateIndex attendance_corrections.date
CREATE INDEX "attendance_corrections_date_idx" ON "attendance_corrections"("date");

-- CreateIndex attendance_corrections.status
CREATE INDEX "attendance_corrections_status_idx" ON "attendance_corrections"("status");

-- AddForeignKey attendance_corrections.employee_id → employees.id
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey attendance_corrections.attendance_id → attendances.id
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_attendance_id_fkey" FOREIGN KEY ("attendance_id") REFERENCES "attendances"("id") ON DELETE SET NULL ON UPDATE CASCADE;
