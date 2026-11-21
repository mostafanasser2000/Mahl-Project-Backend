const express = require('express');
const bcrypt = require('bcryptjs');
const prisma = require('../db');
const { authMiddleware, adminMiddleware } = require('../middleware/auth');

const router = express.Router();

function parsePermissions(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

router.get('/', authMiddleware, adminMiddleware, async (req, res) => {
  const users = await prisma.user.findMany({ orderBy: { created_at: 'desc' } });
  res.json(
    users.map((u) => ({
      id: u.id,
      user_id: u.id,
      username: u.username,
      full_name: u.full_name,
      role: u.role,
      permissions: parsePermissions(u.permissions),
      is_active: u.is_active,
      created_at: u.created_at,
    })),
  );
});

router.post('/', authMiddleware, adminMiddleware, async (req, res) => {
  const { username, password, fullName, role = 'worker', permissions = [] } = req.body;
  if (!username || !password)
    return res.status(400).json({ message: 'Username and password required' });

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const safePermissions = Array.isArray(permissions) ? permissions : parsePermissions(permissions);

    const user = await prisma.user.create({
      data: {
        username: username.trim(),
        full_name: fullName?.trim() || null,
        password_hash: passwordHash,
        role,
        permissions: JSON.stringify(safePermissions),
      },
    });

    res.json({
      id: user.id,
      user_id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      permissions: safePermissions,
      is_active: user.is_active,
      created_at: user.created_at,
    });
  } catch (err) {
    console.error(err);
    if (err.code === 'P2002')
      return res.status(400).json({ message: 'اسم المستخدم موجود بالفعل' });
    res.status(500).json({ message: 'Server error' });
  }
});

router.put('/:id', authMiddleware, adminMiddleware, async (req, res) => {
  const userId = parseInt(req.params.id, 10);
  if (isNaN(userId)) return res.status(400).json({ message: 'Invalid user ID' });
  const { fullName, password, role, is_active, permissions } = req.body;

  const data = {};
  if (fullName !== undefined) data.full_name = fullName?.trim() || null;
  if (role !== undefined) data.role = role;
  if (is_active !== undefined) data.is_active = is_active;
  if (permissions !== undefined) {
    const safePerms = Array.isArray(permissions) ? permissions : parsePermissions(permissions);
    data.permissions = JSON.stringify(safePerms);
  }
  if (password) {
    if (password.length < 6)
      return res
        .status(400)
        .json({ message: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });
    data.password_hash = await bcrypt.hash(password, 10);
  }

  try {
    const user = await prisma.user.update({
      where: { id: userId },
      data,
    });
    res.json({
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      permissions: parsePermissions(user.permissions),
      is_active: user.is_active,
      created_at: user.created_at,
    });
  } catch (err) {
    if (err.code === 'P2025')
      return res.status(404).json({ message: 'User not found' });
    res.status(500).json({ message: 'Server error' });
  }
});

router.delete('/:id', authMiddleware, adminMiddleware, async (req, res) => {
  const userId = parseInt(req.params.id, 10);
  if (isNaN(userId)) return res.status(400).json({ message: 'معرف المستخدم غير صحيح' });

  const currentAdminId = parseInt(req.user.id, 10);

  try {
    const targetUser = await prisma.user.findUnique({ where: { id: userId } });
    if (!targetUser) return res.status(404).json({ message: 'المستخدم غير موجود' });

    // Disallow deleting any admin user
    if (targetUser.role === 'admin') {
      return res.status(400).json({ message: 'لا يمكن حذف حساب مسؤول النظام (المدير)' });
    }

    // Disallow deleting oneself
    if (targetUser.id === currentAdminId) {
      return res.status(400).json({ message: 'لا يمكن حذف حسابك الحالي' });
    }

    // Reassign transactions, invoices, expenses, orders to current admin to preserve financial integrity
    await prisma.$transaction([
      prisma.customerTransaction.updateMany({
        where: { performed_by: userId },
        data: { performed_by: currentAdminId },
      }),
      prisma.invoice.updateMany({
        where: { user_id: userId },
        data: { user_id: currentAdminId },
      }),
      prisma.expense.updateMany({
        where: { user_id: userId },
        data: { user_id: currentAdminId },
      }),
      prisma.order.updateMany({
        where: { user_id: userId },
        data: { user_id: currentAdminId },
      }),
      prisma.user.delete({
        where: { id: userId },
      }),
    ]);

    res.json({ success: true, message: 'تم حذف المستخدم بنجاح' });
  } catch (err) {
    console.error('Error deleting user:', err);
    res.status(500).json({ message: 'حدث خطأ أثناء حذف المستخدم' });
  }
});

module.exports = router;
