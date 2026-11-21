const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'ledger-book-local-secret-2024';

function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const token = authHeader.slice(7);
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch {
    return res.status(401).json({ message: 'Invalid token' });
  }
}

function adminMiddleware(req, res, next) {
  if (req.user && req.user.role === 'admin') {
    next();
  } else {
    res.status(403).json({ message: 'Forbidden: Admin role required' });
  }
}

function getUserPermissions(user) {
  if (!user) return [];
  if (Array.isArray(user.permissions)) return user.permissions;
  if (typeof user.permissions === 'string') {
    try {
      const parsed = JSON.parse(user.permissions);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function requirePermission(permissionKey) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    if (req.user.role === 'admin') {
      return next();
    }
    const permissions = getUserPermissions(req.user);
    if (permissions.includes(permissionKey) || permissions.includes('*')) {
      return next();
    }
    return res.status(403).json({
      message: `Forbidden: Missing required permission (${permissionKey})`,
    });
  };
}

function requireAnyPermission(permissionKeys) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    if (req.user.role === 'admin') {
      return next();
    }
    const permissions = getUserPermissions(req.user);
    const hasAny = permissionKeys.some(
      (k) => permissions.includes(k) || permissions.includes('*')
    );
    if (hasAny) {
      return next();
    }
    return res.status(403).json({
      message: `Forbidden: Requires one of [${permissionKeys.join(', ')}]`,
    });
  };
}

module.exports = {
  authMiddleware,
  adminMiddleware,
  requirePermission,
  requireAnyPermission,
  JWT_SECRET,
};
