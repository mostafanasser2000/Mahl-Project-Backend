const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const syncService = require('../services/syncService');
const updateService = require('../services/updateService');
const { authMiddleware, adminMiddleware } = require('../middleware/auth');

const router = express.Router();
const uploadBackup = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB max
});

// Apply auth and admin check to all system routes
router.use(authMiddleware, adminMiddleware);

/**
 * GET /api/system/health
 * Comprehensive health status of the local instance and cloud connectivity
 */
router.get('/health', async (req, res) => {
  try {
    const dbPath = path.join(__dirname, '..', 'prisma', 'data', 'ledger.db');
    let localDb = { exists: false, sizeBytes: 0, sizeFormatted: '0 KB' };
    if (fs.existsSync(dbPath)) {
      const stat = fs.statSync(dbPath);
      localDb = {
        exists: true,
        sizeBytes: stat.size,
        sizeFormatted: `${(stat.size / 1024).toFixed(1)} KB`,
        updatedAt: stat.mtime.toISOString(),
      };
    }

    const [cloudConn, syncStats] = await Promise.all([
      syncService.checkCloudConnection(),
      syncService.getSyncStats(),
    ]);

    const backups = syncService.listBackups().slice(0, 5);

    res.json({
      online: cloudConn.online,
      latencyMs: cloudConn.latencyMs,
      error: cloudConn.error || null,
      localDb,
      backupDir: syncService.getBackupDirPath(),
      localStats: syncStats.localStats,
      cloudStats: syncStats.cloudStats,
      lastSync: syncStats.lastSync,
      recentBackups: backups,
      serverTime: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Error fetching system health' });
  }
});

/**
 * POST /api/system/sync
 * Trigger database synchronization between local SQLite and Neon
 */
router.post('/sync', async (req, res) => {
  const { direction = 'push' } = req.body;
  try {
    const result = await syncService.syncDatabases({ direction });
    res.json(result);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to synchronize databases' });
  }
});

/**
 * POST /api/system/backup
 * Create an immediate snapshot backup of local SQLite
 */
router.post('/backup', async (req, res) => {
  try {
    const backup = await syncService.backupLocalDatabase('user-manual');
    res.json(backup);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to create backup' });
  }
});

/**
 * GET /api/system/backups
 * List all available local database backups
 */
router.get('/backups', (req, res) => {
  try {
    const backups = syncService.listBackups();
    res.json(backups);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to list backups' });
  }
});

/**
 * GET /api/system/backups/:filename/download
 * Download a local .db backup file
 */
router.get('/backups/:filename/download', (req, res) => {
  try {
    const filePath = syncService.getBackupFilePath(req.params.filename);
    res.download(filePath, path.basename(filePath));
  } catch (err) {
    res.status(404).json({ message: err.message || 'Backup file not found' });
  }
});

/**
 * POST /api/system/backups/restore
 * Restore local SQLite from an existing backup filename or uploaded .db file
 */
router.post('/backups/restore', uploadBackup.single('file'), async (req, res) => {
  try {
    const filename = req.body?.filename;
    const buffer = req.file?.buffer;
    if (!filename && !buffer) {
      return res.status(400).json({ message: 'يرجى تحديد ملف نسخة احتياطية للاستعادة' });
    }
    const result = await syncService.restoreLocalDatabase({ filename, buffer });
    res.json(result);
  } catch (err) {
    res.status(500).json({ message: err.message || 'فشلت عملية استعادة النسخة الاحتياطية' });
  }
});

/**
 * GET /api/system/updates/check
 * Check if Git updates are available for frontend or backend
 */
router.get('/updates/check', async (req, res) => {
  try {
    const status = await updateService.checkForUpdates();
    res.json(status);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to check for updates' });
  }
});

/**
 * POST /api/system/updates/apply
 * Apply available updates (git pull, prisma push)
 */
router.post('/updates/apply', async (req, res) => {
  try {
    const status = await updateService.checkForUpdates();
    if (!status.updateAvailable) {
      return res.status(400).json({
        message: 'لا توجد تحديثات متاحة حالياً في الواجهة الأمامية أو الخلفية',
      });
    }
    const result = await updateService.applyUpdates();
    res.json(result);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to apply updates' });
  }
});

module.exports = router;
