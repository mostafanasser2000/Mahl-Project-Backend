-- Migration: Convert all models from UUID (TEXT) to Sequential Auto-increment (INTEGER) IDs and add SKU to products
-- Prisma's migrate engine wraps this whole file in its own transaction automatically for Postgres,
-- so no explicit BEGIN/COMMIT here. If any statement fails, Prisma rolls the whole migration back.

-- Safety check: capture row counts before the migration so we can compare after.
-- If any of these tables don't exist yet, comment out the corresponding line.
CREATE TEMP TABLE _pre_migration_counts AS
SELECT 'customers' AS table_name, COUNT(*) AS cnt FROM "customers"
UNION ALL SELECT 'users', COUNT(*) FROM "users"
UNION ALL SELECT 'customer_transactions', COUNT(*) FROM "customer_transactions"
UNION ALL SELECT 'categories', COUNT(*) FROM "categories"
UNION ALL SELECT 'products', COUNT(*) FROM "products"
UNION ALL SELECT 'invoices', COUNT(*) FROM "invoices"
UNION ALL SELECT 'invoice_items', COUNT(*) FROM "invoice_items"
UNION ALL SELECT 'expenses', COUNT(*) FROM "expenses"
UNION ALL SELECT 'purchase_invoices', COUNT(*) FROM "purchase_invoices"
UNION ALL SELECT 'purchase_invoice_items', COUNT(*) FROM "purchase_invoice_items"
UNION ALL SELECT 'orders', COUNT(*) FROM "orders"
UNION ALL SELECT 'installment_plan_configs', COUNT(*) FROM "installment_plan_configs"
UNION ALL SELECT 'return_transactions', COUNT(*) FROM "return_transactions"
UNION ALL SELECT 'return_items', COUNT(*) FROM "return_items";

-- Step 1: Drop foreign key constraints temporarily
ALTER TABLE "products" DROP CONSTRAINT IF EXISTS "products_category_id_fkey";
ALTER TABLE "customer_transactions" DROP CONSTRAINT IF EXISTS "customer_transactions_customer_id_fkey";
ALTER TABLE "customer_transactions" DROP CONSTRAINT IF EXISTS "customer_transactions_performed_by_fkey";
ALTER TABLE "invoices" DROP CONSTRAINT IF EXISTS "invoices_user_id_fkey";
ALTER TABLE "invoices" DROP CONSTRAINT IF EXISTS "invoices_customer_id_fkey";
ALTER TABLE "invoice_items" DROP CONSTRAINT IF EXISTS "invoice_items_invoice_id_fkey";
ALTER TABLE "invoice_items" DROP CONSTRAINT IF EXISTS "invoice_items_product_id_fkey";
ALTER TABLE "expenses" DROP CONSTRAINT IF EXISTS "expenses_user_id_fkey";
ALTER TABLE "purchase_invoices" DROP CONSTRAINT IF EXISTS "purchase_invoices_expense_id_fkey";
ALTER TABLE "purchase_invoice_items" DROP CONSTRAINT IF EXISTS "purchase_invoice_items_purchase_invoice_id_fkey";
ALTER TABLE "purchase_invoice_items" DROP CONSTRAINT IF EXISTS "purchase_invoice_items_product_id_fkey";
ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "orders_user_id_fkey";
ALTER TABLE "return_transactions" DROP CONSTRAINT IF EXISTS "return_transactions_invoice_id_fkey";
ALTER TABLE "return_items" DROP CONSTRAINT IF EXISTS "return_items_return_transaction_id_fkey";
ALTER TABLE "return_items" DROP CONSTRAINT IF EXISTS "return_items_product_id_fkey";

-- Step 2: Add integer ID columns and map existing records
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "invoice_items" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "customer_transactions" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "purchase_invoices" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "purchase_invoice_items" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "installment_plan_configs" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "return_transactions" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;
ALTER TABLE "return_items" ADD COLUMN IF NOT EXISTS "new_id" SERIAL;

-- Step 3: Add new FK columns to hold integer references
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "new_category_id" INTEGER;
ALTER TABLE "customer_transactions" ADD COLUMN IF NOT EXISTS "new_customer_id" INTEGER;
ALTER TABLE "customer_transactions" ADD COLUMN IF NOT EXISTS "new_performed_by" INTEGER;
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "new_user_id" INTEGER;
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "new_customer_id" INTEGER;
ALTER TABLE "invoice_items" ADD COLUMN IF NOT EXISTS "new_invoice_id" INTEGER;
ALTER TABLE "invoice_items" ADD COLUMN IF NOT EXISTS "new_product_id" INTEGER;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "new_user_id" INTEGER;
ALTER TABLE "purchase_invoices" ADD COLUMN IF NOT EXISTS "new_expense_id" INTEGER;
ALTER TABLE "purchase_invoice_items" ADD COLUMN IF NOT EXISTS "new_purchase_invoice_id" INTEGER;
ALTER TABLE "purchase_invoice_items" ADD COLUMN IF NOT EXISTS "new_product_id" INTEGER;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "new_user_id" INTEGER;
ALTER TABLE "return_transactions" ADD COLUMN IF NOT EXISTS "new_invoice_id" INTEGER;
ALTER TABLE "return_transactions" ADD COLUMN IF NOT EXISTS "new_returned_by" INTEGER;
ALTER TABLE "return_items" ADD COLUMN IF NOT EXISTS "new_return_transaction_id" INTEGER;
ALTER TABLE "return_items" ADD COLUMN IF NOT EXISTS "new_product_id" INTEGER;

-- Step 4: Populate new FK references based on old UUID matches
UPDATE "products" p SET "new_category_id" = c."new_id" FROM "categories" c WHERE p."category_id" = c."id";
UPDATE "customer_transactions" ct SET "new_customer_id" = c."new_id" FROM "customers" c WHERE ct."customer_id" = c."id";
UPDATE "customer_transactions" ct SET "new_performed_by" = u."new_id" FROM "users" u WHERE ct."performed_by" = u."id";
UPDATE "invoices" inv SET "new_user_id" = u."new_id" FROM "users" u WHERE inv."user_id" = u."id";
UPDATE "invoices" inv SET "new_customer_id" = c."new_id" FROM "customers" c WHERE inv."customer_id" = c."id";
UPDATE "invoice_items" ii SET "new_invoice_id" = inv."new_id" FROM "invoices" inv WHERE ii."invoice_id" = inv."id";
UPDATE "invoice_items" ii SET "new_product_id" = p."new_id" FROM "products" p WHERE ii."product_id" = p."id";
UPDATE "expenses" exp SET "new_user_id" = u."new_id" FROM "users" u WHERE exp."user_id" = u."id";
UPDATE "purchase_invoices" pi SET "new_expense_id" = exp."new_id" FROM "expenses" exp WHERE pi."expense_id" = exp."id";
UPDATE "purchase_invoice_items" pii SET "new_purchase_invoice_id" = pi."new_id" FROM "purchase_invoices" pi WHERE pii."purchase_invoice_id" = pi."id";
UPDATE "purchase_invoice_items" pii SET "new_product_id" = p."new_id" FROM "products" p WHERE pii."product_id" = p."id";
UPDATE "orders" o SET "new_user_id" = u."new_id" FROM "users" u WHERE o."user_id" = u."id";
UPDATE "return_transactions" rt SET "new_invoice_id" = inv."new_id" FROM "invoices" inv WHERE rt."invoice_id" = inv."id";
UPDATE "return_transactions" rt SET "new_returned_by" = u."new_id" FROM "users" u WHERE rt."returned_by" = u."id";
UPDATE "return_items" ri SET "new_return_transaction_id" = rt."new_id" FROM "return_transactions" rt WHERE ri."return_transaction_id" = rt."id";
UPDATE "return_items" ri SET "new_product_id" = p."new_id" FROM "products" p WHERE ri."product_id" = p."id";

-- Step 5: Drop primary keys and old columns, rename new columns
-- Users
ALTER TABLE "users" DROP CONSTRAINT "users_pkey";
ALTER TABLE "users" DROP COLUMN "id";
ALTER TABLE "users" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "users" ADD CONSTRAINT "users_pkey" PRIMARY KEY ("id");

-- Categories
ALTER TABLE "categories" DROP CONSTRAINT "categories_pkey";
ALTER TABLE "categories" DROP COLUMN "id";
ALTER TABLE "categories" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "categories" ADD CONSTRAINT "categories_pkey" PRIMARY KEY ("id");

-- Customers
ALTER TABLE "customers" DROP CONSTRAINT "customers_pkey";
ALTER TABLE "customers" DROP COLUMN "id";
ALTER TABLE "customers" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "customers" ADD CONSTRAINT "customers_pkey" PRIMARY KEY ("id");

-- Products
ALTER TABLE "products" DROP CONSTRAINT "products_pkey";
ALTER TABLE "products" DROP COLUMN "id";
ALTER TABLE "products" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "products" DROP COLUMN "category_id";
ALTER TABLE "products" RENAME COLUMN "new_category_id" TO "category_id";
ALTER TABLE "products" ADD CONSTRAINT "products_pkey" PRIMARY KEY ("id");

-- Add SKU column & index
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "sku" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "products_sku_key" ON "products"("sku");
CREATE INDEX IF NOT EXISTS "products_sku_idx" ON "products"("sku");

-- Customer Transactions
ALTER TABLE "customer_transactions" DROP CONSTRAINT "customer_transactions_pkey";
ALTER TABLE "customer_transactions" DROP COLUMN "id";
ALTER TABLE "customer_transactions" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "customer_transactions" DROP COLUMN "customer_id";
ALTER TABLE "customer_transactions" RENAME COLUMN "new_customer_id" TO "customer_id";
ALTER TABLE "customer_transactions" DROP COLUMN "performed_by";
ALTER TABLE "customer_transactions" RENAME COLUMN "new_performed_by" TO "performed_by";
ALTER TABLE "customer_transactions" ALTER COLUMN "customer_id" SET NOT NULL;
ALTER TABLE "customer_transactions" ADD CONSTRAINT "customer_transactions_pkey" PRIMARY KEY ("id");

-- Invoices
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_pkey";
ALTER TABLE "invoices" DROP COLUMN "id";
ALTER TABLE "invoices" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "invoices" DROP COLUMN "user_id";
ALTER TABLE "invoices" RENAME COLUMN "new_user_id" TO "user_id";
ALTER TABLE "invoices" DROP COLUMN "customer_id";
ALTER TABLE "invoices" RENAME COLUMN "new_customer_id" TO "customer_id";
ALTER TABLE "invoices" ALTER COLUMN "user_id" SET NOT NULL;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_pkey" PRIMARY KEY ("id");

-- Invoice Items
ALTER TABLE "invoice_items" DROP CONSTRAINT "invoice_items_pkey";
ALTER TABLE "invoice_items" DROP COLUMN "id";
ALTER TABLE "invoice_items" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "invoice_items" DROP COLUMN "invoice_id";
ALTER TABLE "invoice_items" RENAME COLUMN "new_invoice_id" TO "invoice_id";
ALTER TABLE "invoice_items" DROP COLUMN "product_id";
ALTER TABLE "invoice_items" RENAME COLUMN "new_product_id" TO "product_id";
ALTER TABLE "invoice_items" ALTER COLUMN "invoice_id" SET NOT NULL;
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_pkey" PRIMARY KEY ("id");

-- Expenses
ALTER TABLE "expenses" DROP CONSTRAINT "expenses_pkey";
ALTER TABLE "expenses" DROP COLUMN "id";
ALTER TABLE "expenses" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "expenses" DROP COLUMN "user_id";
ALTER TABLE "expenses" RENAME COLUMN "new_user_id" TO "user_id";
ALTER TABLE "expenses" ALTER COLUMN "user_id" SET NOT NULL;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_pkey" PRIMARY KEY ("id");

-- Purchase Invoices
ALTER TABLE "purchase_invoices" DROP CONSTRAINT "purchase_invoices_pkey";
ALTER TABLE "purchase_invoices" DROP COLUMN "id";
ALTER TABLE "purchase_invoices" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "purchase_invoices" DROP COLUMN "expense_id";
ALTER TABLE "purchase_invoices" RENAME COLUMN "new_expense_id" TO "expense_id";
ALTER TABLE "purchase_invoices" ALTER COLUMN "expense_id" SET NOT NULL;
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_pkey" PRIMARY KEY ("id");
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_invoices_expense_id_key" ON "purchase_invoices"("expense_id");

-- Purchase Invoice Items
ALTER TABLE "purchase_invoice_items" DROP CONSTRAINT "purchase_invoice_items_pkey";
ALTER TABLE "purchase_invoice_items" DROP COLUMN "id";
ALTER TABLE "purchase_invoice_items" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "purchase_invoice_items" DROP COLUMN "purchase_invoice_id";
ALTER TABLE "purchase_invoice_items" RENAME COLUMN "new_purchase_invoice_id" TO "purchase_invoice_id";
ALTER TABLE "purchase_invoice_items" DROP COLUMN "product_id";
ALTER TABLE "purchase_invoice_items" RENAME COLUMN "new_product_id" TO "product_id";
ALTER TABLE "purchase_invoice_items" ALTER COLUMN "purchase_invoice_id" SET NOT NULL;
ALTER TABLE "purchase_invoice_items" ADD CONSTRAINT "purchase_invoice_items_pkey" PRIMARY KEY ("id");

-- Orders
ALTER TABLE "orders" DROP CONSTRAINT "orders_pkey";
ALTER TABLE "orders" DROP COLUMN "id";
ALTER TABLE "orders" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "orders" DROP COLUMN "user_id";
ALTER TABLE "orders" RENAME COLUMN "new_user_id" TO "user_id";
ALTER TABLE "orders" ALTER COLUMN "user_id" SET NOT NULL;
ALTER TABLE "orders" ADD CONSTRAINT "orders_pkey" PRIMARY KEY ("id");

-- Installment Plan Configs
ALTER TABLE "installment_plan_configs" DROP CONSTRAINT "installment_plan_configs_pkey";
ALTER TABLE "installment_plan_configs" DROP COLUMN "id";
ALTER TABLE "installment_plan_configs" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "installment_plan_configs" ADD CONSTRAINT "installment_plan_configs_pkey" PRIMARY KEY ("id");

-- Return Transactions
ALTER TABLE "return_transactions" DROP CONSTRAINT "return_transactions_pkey";
ALTER TABLE "return_transactions" DROP COLUMN "id";
ALTER TABLE "return_transactions" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "return_transactions" DROP COLUMN "invoice_id";
ALTER TABLE "return_transactions" RENAME COLUMN "new_invoice_id" TO "invoice_id";
ALTER TABLE "return_transactions" DROP COLUMN "returned_by";
ALTER TABLE "return_transactions" RENAME COLUMN "new_returned_by" TO "returned_by";
ALTER TABLE "return_transactions" ALTER COLUMN "invoice_id" SET NOT NULL;
ALTER TABLE "return_transactions" ALTER COLUMN "returned_by" SET NOT NULL;
ALTER TABLE "return_transactions" ADD CONSTRAINT "return_transactions_pkey" PRIMARY KEY ("id");

-- Return Items
ALTER TABLE "return_items" DROP CONSTRAINT "return_items_pkey";
ALTER TABLE "return_items" DROP COLUMN "id";
ALTER TABLE "return_items" RENAME COLUMN "new_id" TO "id";
ALTER TABLE "return_items" DROP COLUMN "return_transaction_id";
ALTER TABLE "return_items" RENAME COLUMN "new_return_transaction_id" TO "return_transaction_id";
ALTER TABLE "return_items" DROP COLUMN "product_id";
ALTER TABLE "return_items" RENAME COLUMN "new_product_id" TO "product_id";
ALTER TABLE "return_items" ALTER COLUMN "return_transaction_id" SET NOT NULL;
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_pkey" PRIMARY KEY ("id");

-- Step 6: Re-add Foreign Keys
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "customer_transactions" ADD CONSTRAINT "customer_transactions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_transactions" ADD CONSTRAINT "customer_transactions_performed_by_fkey" FOREIGN KEY ("performed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "purchase_invoice_items" ADD CONSTRAINT "purchase_invoice_items_purchase_invoice_id_fkey" FOREIGN KEY ("purchase_invoice_id") REFERENCES "purchase_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "purchase_invoice_items" ADD CONSTRAINT "purchase_invoice_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "return_transactions" ADD CONSTRAINT "return_transactions_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_return_transaction_id_fkey" FOREIGN KEY ("return_transaction_id") REFERENCES "return_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Step 7: Verify row counts match exactly. If any table lost or gained rows, abort.
DO $$
DECLARE
  mismatch RECORD;
BEGIN
  FOR mismatch IN
    SELECT pre.table_name, pre.cnt AS before_count,
           CASE pre.table_name
             WHEN 'customers' THEN (SELECT COUNT(*) FROM "customers")
             WHEN 'users' THEN (SELECT COUNT(*) FROM "users")
             WHEN 'customer_transactions' THEN (SELECT COUNT(*) FROM "customer_transactions")
             WHEN 'categories' THEN (SELECT COUNT(*) FROM "categories")
             WHEN 'products' THEN (SELECT COUNT(*) FROM "products")
             WHEN 'invoices' THEN (SELECT COUNT(*) FROM "invoices")
             WHEN 'invoice_items' THEN (SELECT COUNT(*) FROM "invoice_items")
             WHEN 'expenses' THEN (SELECT COUNT(*) FROM "expenses")
             WHEN 'purchase_invoices' THEN (SELECT COUNT(*) FROM "purchase_invoices")
             WHEN 'purchase_invoice_items' THEN (SELECT COUNT(*) FROM "purchase_invoice_items")
             WHEN 'orders' THEN (SELECT COUNT(*) FROM "orders")
             WHEN 'installment_plan_configs' THEN (SELECT COUNT(*) FROM "installment_plan_configs")
             WHEN 'return_transactions' THEN (SELECT COUNT(*) FROM "return_transactions")
             WHEN 'return_items' THEN (SELECT COUNT(*) FROM "return_items")
           END AS after_count
    FROM _pre_migration_counts pre
  LOOP
    IF mismatch.before_count IS DISTINCT FROM mismatch.after_count THEN
      RAISE EXCEPTION 'Row count mismatch on table %: before=%, after=%. Rolling back.',
        mismatch.table_name, mismatch.before_count, mismatch.after_count;
    END IF;
  END LOOP;
END $$;

-- If you got here, all row counts matched. Prisma will commit automatically when the migration finishes.