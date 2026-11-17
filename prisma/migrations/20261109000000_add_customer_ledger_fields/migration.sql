-- AlterTable
ALTER TABLE "customers" ADD COLUMN "ledger_page" TEXT;
ALTER TABLE "customers" ADD COLUMN "ledger_type" TEXT DEFAULT 'الجديد';

-- Set all existing customers to default 'الجديد'
UPDATE "customers" SET "ledger_type" = 'الجديد' WHERE "ledger_type" IS NULL;

