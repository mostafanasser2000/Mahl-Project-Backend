const express = require('express');
const { v4: uuidv4 } = require('uuid');
const prisma = require('../db');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

router.get('/', authMiddleware, async (req, res) => {
  res.json(await prisma.order.findMany({ orderBy: { created_at: 'desc' } }));
});

router.post('/', authMiddleware, async (req, res) => {
  const { customer_name, request, notes } = req.body;
  if (!customer_name || !request)
    return res.status(400).json({ message: 'customer_name and request required' });

  const order = await prisma.order.create({
    data: { id: uuidv4(), customer_name, request, notes: notes || null, user_id: req.user.id, status: 'pending' },
  });
  res.json(order);
});

router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const order = await prisma.order.update({
      where: { id: req.params.id },
      data: req.body,
    });
    res.json(order);
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ message: 'Order not found' });
    throw err;
  }
});

router.delete('/:id', authMiddleware, async (req, res) => {
  await prisma.order.delete({ where: { id: req.params.id } });
  res.json({ success: true });
});

module.exports = router;
