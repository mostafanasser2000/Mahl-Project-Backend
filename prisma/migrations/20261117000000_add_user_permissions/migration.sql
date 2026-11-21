-- AlterTable
ALTER TABLE "users" ADD COLUMN "permissions" TEXT DEFAULT '[]';

-- Update existing users to default '[]'
UPDATE "users" SET "permissions" = '[]' WHERE "permissions" IS NULL;
