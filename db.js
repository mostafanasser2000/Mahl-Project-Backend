const { PrismaClient } = require('@prisma/client');
const path = require('path');
const fs = require('fs');

// Load env vars from backend/.env if it exists
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  const envConfig = fs.readFileSync(envPath, 'utf8');
  envConfig.split('\n').forEach(line => {
    const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
    if (match) {
      const key = match[1];
      let value = match[2] || '';
      if (value.startsWith('"') && value.endsWith('"')) {
        value = value.substring(1, value.length - 1);
      } else if (value.startsWith("'") && value.endsWith("'")) {
        value = value.substring(1, value.length - 1);
      }
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  });
}

const dbUrl = process.env.DATABASE_URL;
let prisma;

if (dbUrl && dbUrl.startsWith('file:')) {
  const dbRelativePath = dbUrl.replace(/^file:/, '');
  let absoluteDbPath = path.isAbsolute(dbRelativePath)
    ? dbRelativePath
    : path.resolve(__dirname, dbRelativePath);
  if (!fs.existsSync(absoluteDbPath) && fs.existsSync(path.resolve(__dirname, 'prisma', dbRelativePath))) {
    absoluteDbPath = path.resolve(__dirname, 'prisma', dbRelativePath);
  }
  console.log(`[Database] Connecting to SQLite database at: ${absoluteDbPath}`);
  prisma = new PrismaClient({
    datasources: {
      db: {
        url: `file:${absoluteDbPath}`,
      },
    },
  });
} else {
  prisma = new PrismaClient();
}

module.exports = prisma;
