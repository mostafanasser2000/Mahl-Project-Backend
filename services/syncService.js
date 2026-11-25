const { Pool } = require("pg");
const fs = require("fs");
const os = require("os");
const path = require("path");
const prisma = require("../db");

function getEnvVar(name) {
  const envPath = path.join(__dirname, "..", ".env");
  if (fs.existsSync(envPath)) {
    try {
      const content = fs.readFileSync(envPath, "utf8");
      const regex = new RegExp(`^\\s*${name}\\s*=\\s*"?([^"\\r\\n]+)"?`, "m");
      const match = content.match(regex);
      if (match) return match[1].trim();
    } catch (e) {}
  }
  return process.env[name] || "";
}

// Read production DB URL
function getProductionDbUrl() {
  const prodUrl = getEnvVar("PRODUCTION_DATABASE_URL");
  if (prodUrl) return prodUrl;
  return process.env.DATABASE_URL && process.env.DATABASE_URL.startsWith("postgres")
    ? process.env.DATABASE_URL
    : "";
}

function createPgPool() {
  const connectionString = getProductionDbUrl();
  if (!connectionString) {
    throw new Error(
      "PRODUCTION_DATABASE_URL is not configured in backend/.env or environment variables",
    );
  }
  return new Pool({
    connectionString,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 25000,
  });
}

function getBackupDir() {
  if (process.env.VERCEL) {
    return path.join("/tmp", "backups");
  }
  const configured = getEnvVar("BACKUP_DIR");
  if (configured) {
    return configured.startsWith("~")
      ? path.join(os.homedir(), configured.slice(1))
      : path.resolve(configured);
  }
  const docsDir = path.join(os.homedir(), "Documents");
  if (fs.existsSync(docsDir)) {
    return path.join(docsDir, "LedgerBook-Backups");
  }
  return path.join(os.homedir(), "LedgerBook-Backups");
}

const backupDir = getBackupDir();
const legacyBackupDir = path.join(__dirname, "..", "prisma", "backups");

try {
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
} catch (err) {
  console.warn("Could not create backup directory:", err.message);
}

const syncHistoryPath = process.env.VERCEL
  ? path.join("/tmp", "sync-history.json")
  : path.join(
      __dirname,
      "..",
      "prisma",
      "data",
      "sync-history.json",
    );

// Table sync specification in dependency order
const TABLE_SPECS = [
  {
    model: "user",
    table: "users",
    fields: [
      "id",
      "username",
      "full_name",
      "password_hash",
      "role",
      "permissions",
      "is_active",
      "created_at",
    ],
    dateFields: ["created_at"],
  },
  {
    model: "category",
    table: "categories",
    fields: ["id", "name", "created_at"],
    dateFields: ["created_at"],
  },
  {
    model: "product",
    table: "products",
    fields: [
      "id",
      "sku",
      "name",
      "barcode",
      "buy_price",
      "sell_price_cash",
      "sell_price_credit",
      "stock",
      "category_id",
      "is_active",
      "image_url",
      "created_at",
      "updated_at",
    ],
    dateFields: ["created_at", "updated_at"],
  },
  {
    model: "installmentPlanConfig",
    table: "installment_plan_configs",
    fields: ["id", "name", "months", "min_amount", "max_amount", "created_at"],
    dateFields: ["created_at"],
  },
  {
    model: "customer",
    table: "customers",
    fields: [
      "id",
      "name",
      "phone",
      "total_debt",
      "monthly_installment",
      "ledger_page",
      "ledger_type",
      "created_at",
      "updated_at",
    ],
    dateFields: ["created_at", "updated_at"],
  },
  {
    model: "customerTransaction",
    table: "customer_transactions",
    fields: [
      "id",
      "customer_id",
      "amount",
      "type",
      "payment_method",
      "note",
      "reference_id",
      "performed_by",
      "created_at",
    ],
    dateFields: ["created_at"],
  },
  {
    model: "invoice",
    table: "invoices",
    fields: [
      "id",
      "user_id",
      "customer_id",
      "customer_name",
      "is_credit",
      "down_payment",
      "payment_status",
      "total_amount",
      "created_at",
      "updated_at",
    ],
    dateFields: ["created_at", "updated_at"],
  },
  {
    model: "invoiceItem",
    table: "invoice_items",
    fields: ["id", "invoice_id", "product_id", "quantity", "price", "cost"],
    dateFields: [],
  },
  {
    model: "expense",
    table: "expenses",
    fields: [
      "id",
      "title",
      "description",
      "amount",
      "date",
      "type",
      "user_id",
      "created_at",
    ],
    dateFields: ["date", "created_at"],
  },
  {
    model: "purchaseInvoice",
    table: "purchase_invoices",
    fields: ["id", "expense_id", "supplier_name", "created_at"],
    dateFields: ["created_at"],
  },
  {
    model: "purchaseInvoiceItem",
    table: "purchase_invoice_items",
    fields: [
      "id",
      "purchase_invoice_id",
      "product_id",
      "product_name",
      "quantity",
      "unit_price",
    ],
    dateFields: [],
  },
  {
    model: "order",
    table: "orders",
    fields: [
      "id",
      "customer_name",
      "request",
      "status",
      "notes",
      "user_id",
      "created_at",
      "updated_at",
    ],
    dateFields: ["created_at", "updated_at"],
  },
  {
    model: "returnTransaction",
    table: "return_transactions",
    fields: ["id", "invoice_id", "returned_by", "total_refund", "created_at"],
    dateFields: ["created_at"],
  },
  {
    model: "returnItem",
    table: "return_items",
    fields: [
      "id",
      "return_transaction_id",
      "product_id",
      "product_name",
      "quantity",
      "price",
    ],
    dateFields: [],
  },
];

class SyncService {
  /**
   * Check connection to Neon cloud DB
   */
  async checkCloudConnection() {
    const start = Date.now();
    let pool;
    try {
      pool = createPgPool();
      await pool.query("SELECT 1");
      const latencyMs = Date.now() - start;
      return { online: true, latencyMs };
    } catch (err) {
      return { online: false, latencyMs: null, error: err.message };
    } finally {
      if (pool) await pool.end().catch(() => {});
    }
  }

  /**
   * Return the active local backup directory path
   */
  getBackupDirPath() {
    return backupDir;
  }

  /**
   * Resolve a safe path for a backup filename
   */
  getBackupFilePath(filename) {
    const safeName = path.basename(String(filename || ""));
    if (!safeName.endsWith(".db")) {
      throw new Error("Invalid backup filename");
    }
    const primaryPath = path.join(backupDir, safeName);
    if (fs.existsSync(primaryPath)) return primaryPath;
    const legacyPath = path.join(legacyBackupDir, safeName);
    if (fs.existsSync(legacyPath)) return legacyPath;
    throw new Error("Backup file not found");
  }

  /**
   * Create an instant snapshot backup of the local SQLite database
   */
  async backupLocalDatabase(label = "manual") {
    const dbPath = path.join(__dirname, "..", "prisma", "data", "ledger.db");
    if (!fs.existsSync(dbPath)) {
      if (process.env.VERCEL) {
        return {
          success: false,
          filename: `backup-${label}-skipped`,
          skipped: true,
          reason: "Running on Vercel (Postgres is primary, no local SQLite file)",
          createdAt: new Date().toISOString(),
        };
      }
      throw new Error(`Database file not found at ${dbPath}`);
    }

    try {
      if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
      }
    } catch (err) {
      console.warn("Could not create backup directory:", err.message);
    }

    // Flush any WAL journal changes into the main .db file before copying
    try {
      await prisma.$executeRawUnsafe("PRAGMA wal_checkpoint(TRUNCATE)");
    } catch (e) {
      // Ignore if not in WAL mode
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = `backup-${label}-${timestamp}.db`;
    const targetPath = path.join(backupDir, filename);

    fs.copyFileSync(dbPath, targetPath);
    const stats = fs.statSync(targetPath);

    return {
      success: true,
      filename,
      filepath: targetPath,
      backupDir,
      sizeBytes: stats.size,
      sizeFormatted: `${(stats.size / 1024).toFixed(1)} KB`,
      createdAt: new Date().toISOString(),
    };
  }

  /**
   * Restore local SQLite database from a backup filename or uploaded buffer
   */
  async restoreLocalDatabase({ filename, buffer }) {
    const dbPath = path.join(__dirname, "..", "prisma", "data", "ledger.db");
    let sourceBuffer = buffer;

    if (!sourceBuffer && filename) {
      const sourcePath = this.getBackupFilePath(filename);
      sourceBuffer = fs.readFileSync(sourcePath);
    }

    if (!sourceBuffer || sourceBuffer.length < 100) {
      throw new Error("ملف النسخة الاحتياطية غير صالح أو فارغ");
    }

    // Verify SQLite magic header ("SQLite format 3\0")
    const header = sourceBuffer.slice(0, 15).toString("utf8");
    if (header !== "SQLite format 3") {
      throw new Error("الملف المحدد ليس قاعدة بيانات SQLite صالحة");
    }

    // Create a safety backup of the current database before overwriting
    let safetyBackup = null;
    if (fs.existsSync(dbPath)) {
      safetyBackup = await this.backupLocalDatabase("pre-restore");
    }

    await prisma.$disconnect();
    try {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      fs.writeFileSync(dbPath, sourceBuffer);
      // Clean up any stale WAL/SHM sidecar files from the previous DB
      for (const suffix of ["-wal", "-shm", "-journal"]) {
        if (fs.existsSync(dbPath + suffix)) {
          fs.unlinkSync(dbPath + suffix);
        }
      }
    } finally {
      await prisma.$connect();
    }

    return {
      success: true,
      message: "تم استعادة قاعدة البيانات بنجاح",
      safetyBackup: safetyBackup?.filename || null,
      restoredAt: new Date().toISOString(),
    };
  }

  /**
   * List existing local database backups
   */
  listBackups() {
    const results = [];
    const seen = new Set();

    for (const dir of [backupDir, legacyBackupDir]) {
      try {
        if (!fs.existsSync(dir)) continue;
        const files = fs.readdirSync(dir).filter((f) => f.endsWith(".db"));
        for (const f of files) {
          if (seen.has(f)) continue;
          seen.add(f);
          const fullPath = path.join(dir, f);
          const stat = fs.statSync(fullPath);
          results.push({
            filename: f,
            filepath: fullPath,
            sizeBytes: stat.size,
            sizeFormatted: `${(stat.size / 1024).toFixed(1)} KB`,
            createdAt: stat.mtime.toISOString(),
          });
        }
      } catch (err) {
        // Ignore unreadable dir
      }
    }

    return results.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  /**
   * Get table counts comparing local SQLite vs Neon Cloud
   */
  async getSyncStats() {
    let pool;
    let cloudOnline = false;
    let cloudStats = {};

    try {
      pool = createPgPool();
      for (const spec of TABLE_SPECS) {
        try {
          const res = await pool.query(`SELECT COUNT(*) FROM "${spec.table}"`);
          cloudStats[spec.table] = parseInt(res.rows[0].count, 10);
        } catch (e) {
          cloudStats[spec.table] = 0;
        }
      }
      cloudOnline = true;
    } catch (err) {
      cloudOnline = false;
    } finally {
      if (pool) await pool.end().catch(() => {});
    }

    const localStats = {};
    for (const spec of TABLE_SPECS) {
      try {
        localStats[spec.table] = await prisma[spec.model].count();
      } catch (e) {
        localStats[spec.table] = 0;
      }
    }

    // Read last sync
    let lastSync = null;
    if (fs.existsSync(syncHistoryPath)) {
      try {
        const history = JSON.parse(fs.readFileSync(syncHistoryPath, "utf8"));
        lastSync = history[history.length - 1] || null;
      } catch (e) {}
    }

    return {
      cloudOnline,
      localStats,
      cloudStats,
      lastSync,
    };
  }

  /**
   * Sync databases (push, pull, or two-way)
   * Note: Local SQLite is the primary source of truth; Neon is the cloud backup.
   */
  async syncDatabases({ direction = "push" } = {}) {
    // 1. Connection check
    const check = await this.checkCloudConnection();
    if (!check.online) {
      throw new Error(
        `تعذر الاتصال بقاعدة بيانات نيون السحابية: ${check.error || "غير متصل بالإنترنت"}`,
      );
    }

    // Safety guard: never wipe Neon with an empty/uninitialized local DB
    if (direction === "push") {
      const localUsers = await prisma.user.count();
      if (localUsers === 0) {
        throw new Error(
          "قاعدة البيانات المحلية فارغة (لا يوجد مستخدمين). تم إلغاء الرفع لحماية النسخة السحابية.",
        );
      }
    }

    // 2. Automatic safety backup before sync
    const backup = await this.backupLocalDatabase("pre-sync");
    console.log(`[Sync] Created safety backup at ${backup.filename}`);

    const pool = createPgPool();
    const results = {
      pulled: {},
      pushed: {},
    };

    try {
      // 3. PULL FROM CLOUD (Neon -> Local SQLite)
      if (direction === "pull" || direction === "two-way") {
        console.log(
          "[Sync] Starting PULL from Neon PostgreSQL to Local SQLite...",
        );
        for (const spec of TABLE_SPECS) {
          let count = 0;
          try {
            const queryRes = await pool.query(
              `SELECT * FROM "${spec.table}" ORDER BY id ASC`,
            );
            for (const row of queryRes.rows) {
              const data = {};
              for (const field of spec.fields) {
                if (row[field] !== undefined) {
                  if (spec.dateFields.includes(field) && row[field]) {
                    data[field] = new Date(row[field]);
                  } else {
                    data[field] = row[field];
                  }
                }
              }

              // Upsert into SQLite
              await prisma[spec.model].upsert({
                where: { id: row.id },
                update: data,
                create: data,
              });
              count++;
            }
            results.pulled[spec.table] = count;
          } catch (tableErr) {
            console.error(
              `[Sync] Error pulling table ${spec.table}:`,
              tableErr.message,
            );
            results.pulled[spec.table] = `Error: ${tableErr.message}`;
          }
        }
      }

      // 4. PUSH TO CLOUD (Local SQLite -> Neon)
      if (direction === "push") {
        console.log(
          "[Sync] Starting ATOMIC MIRROR PUSH from Local SQLite to Neon PostgreSQL...",
        );
        const client = await pool.connect();
        try {
          await client.query("BEGIN");

          // Clear existing cloud tables in reverse dependency order
          for (let i = TABLE_SPECS.length - 1; i >= 0; i--) {
            const spec = TABLE_SPECS[i];
            await client.query(`DELETE FROM "${spec.table}"`);
          }

          // Insert all local SQLite rows in forward dependency order
          for (const spec of TABLE_SPECS) {
            const localRows = await prisma[spec.model].findMany({
              orderBy: { id: "asc" },
            });

            if (localRows.length > 0) {
              for (const row of localRows) {
                const cols = [];
                const placeholders = [];
                const values = [];

                let idx = 1;
                for (const field of spec.fields) {
                  if (row[field] !== undefined) {
                    cols.push(`"${field}"`);
                    placeholders.push(`$${idx}`);
                    values.push(row[field]);
                    idx++;
                  }
                }

                const query = `
                  INSERT INTO "${spec.table}" (${cols.join(", ")})
                  VALUES (${placeholders.join(", ")})
                `;
                await client.query(query, values);
              }
            }
            results.pushed[spec.table] = localRows.length;

            // Safely reset Postgres sequence if it exists
            await client.query(`
              DO $$
              DECLARE
                seq_name text;
                max_val integer;
              BEGIN
                seq_name := pg_get_serial_sequence('${spec.table}', 'id');
                IF seq_name IS NOT NULL THEN
                  EXECUTE 'SELECT COALESCE(MAX(id), 1) FROM "${spec.table}"' INTO max_val;
                  PERFORM setval(seq_name, max_val);
                END IF;
              END $$;
            `);
          }

          await client.query("COMMIT");
        } catch (pushErr) {
          await client.query("ROLLBACK").catch(() => {});
          throw new Error(`فشل رفع البيانات إلى نيون (تم التراجع لحماية السحابة): ${pushErr.message}`);
        } finally {
          client.release();
        }
      } else if (direction === "two-way") {
        console.log(
          "[Sync] Starting PUSH from Local SQLite to Neon PostgreSQL...",
        );
        for (const spec of TABLE_SPECS) {
          let count = 0;
          try {
            const localRows = await prisma[spec.model].findMany({
              orderBy: { id: "asc" },
            });
            if (localRows.length > 0) {
              for (const row of localRows) {
                const cols = [];
                const placeholders = [];
                const values = [];
                const updates = [];

                let idx = 1;
                for (const field of spec.fields) {
                  if (row[field] !== undefined) {
                    cols.push(`"${field}"`);
                    placeholders.push(`$${idx}`);
                    values.push(row[field]);
                    if (field !== "id") {
                      updates.push(`"${field}" = EXCLUDED."${field}"`);
                    }
                    idx++;
                  }
                }

                const conflictClause =
                  updates.length > 0
                    ? `ON CONFLICT (id) DO UPDATE SET ${updates.join(", ")}`
                    : `ON CONFLICT (id) DO NOTHING`;

                const query = `
                  INSERT INTO "${spec.table}" (${cols.join(", ")})
                  VALUES (${placeholders.join(", ")})
                  ${conflictClause}
                `;

                await pool.query(query, values);
                count++;
              }
            }
            results.pushed[spec.table] = count;

            // Safely reset Postgres sequence if it exists
            try {
              await pool.query(`
                DO $$
                DECLARE
                  seq_name text;
                  max_val integer;
                BEGIN
                  seq_name := pg_get_serial_sequence('${spec.table}', 'id');
                  IF seq_name IS NOT NULL THEN
                    EXECUTE 'SELECT COALESCE(MAX(id), 1) FROM "${spec.table}"' INTO max_val;
                    PERFORM setval(seq_name, max_val);
                  END IF;
                END $$;
              `);
            } catch (seqErr) {
              // Ignore if table does not have a sequence
            }
          } catch (tableErr) {
            console.error(
              `[Sync] Error pushing table ${spec.table}:`,
              tableErr.message,
            );
            results.pushed[spec.table] = `Error: ${tableErr.message}`;
          }
        }
      }

      // 5. Save history record
      const syncRecord = {
        timestamp: new Date().toISOString(),
        direction,
        backupFile: backup.filename,
        results,
        status: "success",
      };

      let history = [];
      if (fs.existsSync(syncHistoryPath)) {
        try {
          history = JSON.parse(fs.readFileSync(syncHistoryPath, "utf8"));
        } catch (e) {}
      }
      history.push(syncRecord);
      if (history.length > 50) history = history.slice(-50);
      try {
        fs.writeFileSync(
          syncHistoryPath,
          JSON.stringify(history, null, 2),
          "utf8",
        );
      } catch (err) {
        console.warn("Could not save sync history:", err.message);
      }

      return {
        success: true,
        message: "تمت مزامنة البيانات بنجاح",
        timestamp: syncRecord.timestamp,
        direction,
        backup: backup.filename,
        results,
      };
    } finally {
      await pool.end().catch(() => {});
    }
  }
}

module.exports = new SyncService();
