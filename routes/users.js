const express = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const prisma = require('../db');
const { authMiddleware, adminMiddleware } = require('../middleware/auth');

const router = express.Router();

router.get('/', authMiddleware, adminMiddleware, async (req, res) => {
  const users = await prisma.user.findMany({ orderBy: { created_at: 'desc' } });
  res.json(
    users.map((u) => ({
      id: u.id,
      user_id: u.id,
      username: u.username,
      full_name: u.full_name,
      role: u.role,
      is_active: u.is_active,
      created_at: u.created_at,
    })),
  );
});

router.post('/', authMiddleware, adminMiddleware, async (req, res) => {
  const { username, password, fullName, role = 'worker' } = req.body;
  if (!username || !password)
    return res.status(400).json({ message: 'Username and password required' });

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        id: uuidv4(),
        username: username.trim(),
        full_name: fullName?.trim() || null,
        password_hash: passwordHash,
        role,
      },
    });
    res.json({
      id: user.id,
      user_id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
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
  const { fullName, password, is_active } = req.body;

  const data = {};
  if (fullName !== undefined) data.full_name = fullName?.trim() || null;
  if (is_active !== undefined) data.is_active = is_active;
  if (password) {
    if (password.length < 6)
      return res
        .status(400)
        .json({ message: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });
    data.password_hash = await bcrypt.hash(password, 10);
  }
  console.log(data);
  try {
    const user = await prisma.user.update({
      where: { id: req.params.id },
      where: { id: userId },
      data,
    });
    res.json({
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      is_active: user.is_active,
      created_at: user.created_at,
    });
  } catch (err) {
    if (err.code === 'P2025')
      return res.status(404).json({ message: 'User not found' });
    throw err;
  }
});

module.exports = router;
