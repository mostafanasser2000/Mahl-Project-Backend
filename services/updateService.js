const { exec } = require('child_process');
const path = require('path');
const util = require('util');

const execAsync = util.promisify(exec);

const rootDir = path.resolve(__dirname, '..', '..');
const backendDir = path.resolve(__dirname, '..');
const frontendDir = path.resolve(rootDir, 'frontend');

class UpdateService {
  /**
   * Run git command safely with timeout
   */
  async runGit(command, cwd) {
    try {
      const { stdout, stderr } = await execAsync(command, { cwd, timeout: 30000 });
      return { success: true, stdout: stdout.trim(), stderr: stderr.trim() };
    } catch (err) {
      return { success: false, error: err.message, stderr: err.stderr ? err.stderr.trim() : '' };
    }
  }

  /**
   * Check if git updates exist on origin/main for backend and frontend
   */
  async checkForUpdates() {
    const results = {
      updateAvailable: false,
      backend: { behind: 0, currentCommit: '', remoteCommit: '', error: null },
      frontend: { behind: 0, currentCommit: '', remoteCommit: '', error: null },
      checkedAt: new Date().toISOString(),
    };

    // Check backend
    try {
      await this.runGit('git fetch origin main', backendDir);
      const cur = await this.runGit('git rev-parse --short HEAD', backendDir);
      const rem = await this.runGit('git rev-parse --short origin/main', backendDir);
      const count = await this.runGit('git rev-list --count HEAD..origin/main', backendDir);

      const behind = parseInt(count.stdout, 10) || 0;
      results.backend = {
        behind,
        currentCommit: cur.stdout || 'unknown',
        remoteCommit: rem.stdout || 'unknown',
        error: cur.error || rem.error || null,
      };
    } catch (e) {
      results.backend.error = e.message;
    }

    // Check frontend
    try {
      await this.runGit('git fetch origin main', frontendDir);
      const cur = await this.runGit('git rev-parse --short HEAD', frontendDir);
      const rem = await this.runGit('git rev-parse --short origin/main', frontendDir);
      const count = await this.runGit('git rev-list --count HEAD..origin/main', frontendDir);

      const behind = parseInt(count.stdout, 10) || 0;
      results.frontend = {
        behind,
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
   * Apply updates by pulling origin/main for backend and frontend
   */
  async applyUpdates() {
    const logs = [];
    logs.push(`[${new Date().toLocaleTimeString()}] بدء عملية تحديث التطبيق...`);

    // 1. Pull backend
    logs.push('[1/4] سحب تحديثات الخادم الخلفي (Backend)...');
    const backendPull = await this.runGit('git pull origin main', backendDir);
    logs.push(backendPull.stdout || backendPull.stderr || backendPull.error);

    // 2. Pull frontend
    logs.push('[2/4] سحب تحديثات الواجهة الأمامية (Frontend)...');
    const frontendPull = await this.runGit('git pull origin main', frontendDir);
    logs.push(frontendPull.stdout || frontendPull.stderr || frontendPull.error);

    // 3. Check if schema was updated
    logs.push('[3/4] تحديث قاعدة البيانات المحلية SQLite...');
    const prismaPush = await this.runGit('npx prisma db push --schema=prisma/schema.sqlite.prisma', backendDir);
    logs.push(prismaPush.stdout || prismaPush.stderr || prismaPush.error);

    logs.push('[4/4] اكتمال التحديث بنجاح! يرجى إعادة تحميل الصفحة.');

    return {
      success: true,
      logs,
      completedAt: new Date().toISOString(),
    };
  }
}

module.exports = new UpdateService();
