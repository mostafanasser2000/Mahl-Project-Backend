const { exec } = require('child_process');
const path = require('path');
const util = require('util');
const syncService = require('./syncService');

const execAsync = util.promisify(exec);

const rootDir = path.resolve(__dirname, '..', '..');
const backendDir = path.resolve(__dirname, '..');
const frontendDir = path.resolve(rootDir, 'frontend');

class UpdateService {
  /**
   * Run git/shell command safely with timeout
   */
  async runGit(command, cwd, timeout = 30000) {
    try {
      const { stdout, stderr } = await execAsync(command, { cwd, timeout });
      return { success: true, stdout: stdout.trim(), stderr: stderr.trim() };
    } catch (err) {
      return { success: false, error: err.message, stderr: err.stderr ? err.stderr.trim() : '' };
    }
  }

  async getBranch(cwd) {
    const res = await this.runGit('git rev-parse --abbrev-ref HEAD', cwd);
    return res.success && res.stdout && res.stdout !== 'HEAD' ? res.stdout : 'main';
  }

  /**
   * Check if git updates exist on origin/<branch> for backend and frontend
   */
  async checkForUpdates() {
    const results = {
      updateAvailable: false,
      backend: { behind: 0, currentCommit: '', remoteCommit: '', branch: 'main', error: null },
      frontend: { behind: 0, currentCommit: '', remoteCommit: '', branch: 'main', error: null },
      checkedAt: new Date().toISOString(),
    };

    // Check backend
    try {
      const branch = await this.getBranch(backendDir);
      await this.runGit(`git fetch origin ${branch}`, backendDir);
      const cur = await this.runGit('git rev-parse --short HEAD', backendDir);
      const rem = await this.runGit(`git rev-parse --short origin/${branch}`, backendDir);
      const count = await this.runGit(`git rev-list --count HEAD..origin/${branch}`, backendDir);

      const behind = parseInt(count.stdout, 10) || 0;
      results.backend = {
        behind,
        branch,
        currentCommit: cur.stdout || 'unknown',
        remoteCommit: rem.stdout || 'unknown',
        error: cur.error || rem.error || null,
      };
    } catch (e) {
      results.backend.error = e.message;
    }

    // Check frontend
    try {
      const branch = await this.getBranch(frontendDir);
      await this.runGit(`git fetch origin ${branch}`, frontendDir);
      const cur = await this.runGit('git rev-parse --short HEAD', frontendDir);
      const rem = await this.runGit(`git rev-parse --short origin/${branch}`, frontendDir);
      const count = await this.runGit(`git rev-list --count HEAD..origin/${branch}`, frontendDir);

      const behind = parseInt(count.stdout, 10) || 0;
      results.frontend = {
        behind,
        branch,
        currentCommit: cur.stdout || 'unknown',
        remoteCommit: rem.stdout || 'unknown',
        error: cur.error || rem.error || null,
      };
    } catch (e) {
      results.frontend.error = e.message;
    }

    results.updateAvailable = results.backend.behind > 0 || results.frontend.behind > 0;
    return results;
  }

  /**
   * Apply updates by backing up local DB, pulling origin/<branch>, installing deps, and syncing SQLite schema
   */
  async applyUpdates() {
    const logs = [];
    logs.push(`[${new Date().toLocaleTimeString()}] بدء عملية تحديث التطبيق...`);

    // 0. Safety backup before updating
    try {
      const backup = await syncService.backupLocalDatabase('pre-update');
      logs.push(`[0/5] ✓ تم أخذ نسخة احتياطية أمان: ${backup.filename}`);
    } catch (e) {
      logs.push(`[0/5] تحذير: تعذر أخذ نسخة احتياطية قبل التحديث: ${e.message}`);
    }

    // 1. Pull backend
    const backendBranch = await this.getBranch(backendDir);
    logs.push(`[1/5] سحب تحديثات الخادم الخلفي (Backend - ${backendBranch})...`);
    const backendPull = await this.runGit(`git pull origin ${backendBranch}`, backendDir);
    logs.push(backendPull.stdout || backendPull.stderr || backendPull.error);

    // 2. Pull frontend
    const frontendBranch = await this.getBranch(frontendDir);
    logs.push(`[2/5] سحب تحديثات الواجهة الأمامية (Frontend - ${frontendBranch})...`);
    const frontendPull = await this.runGit(`git pull origin ${frontendBranch}`, frontendDir);
    logs.push(frontendPull.stdout || frontendPull.stderr || frontendPull.error);

    // 3. Install any new dependencies
    logs.push('[3/5] التحقق من المكتبات والحزم الجديدة...');
    const backendNpm = await this.runGit('npm install', backendDir, 120000);
    if (!backendNpm.success) logs.push(`Backend npm install: ${backendNpm.stderr || backendNpm.error}`);
    const frontendNpm = await this.runGit('npm install', frontendDir, 120000);
    if (!frontendNpm.success) logs.push(`Frontend npm install: ${frontendNpm.stderr || frontendNpm.error}`);

    // 4. Update SQLite schema & Prisma client
    logs.push('[4/5] تحديث قاعدة البيانات المحلية SQLite...');
    await this.runGit('npx prisma generate --schema=prisma/schema.sqlite.prisma', backendDir, 60000);
    const prismaPush = await this.runGit(
      'DATABASE_URL="file:./data/ledger.db" npx prisma db push --schema=prisma/schema.sqlite.prisma',
      backendDir,
      60000
    );
    logs.push(prismaPush.stdout || prismaPush.stderr || prismaPush.error);

    logs.push('[5/5] اكتمال التحديث بنجاح! يرجى إعادة تشغيل التطبيق أو تحديث الصفحة.');

    return {
      success: true,
      logs,
      completedAt: new Date().toISOString(),
    };
  }
}

module.exports = new UpdateService();
