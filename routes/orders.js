const express = require('express');
const prisma = require('../db');
const { authMiddleware, requirePermission } = require('../middleware/auth');

const router = express.Router();

router.get('/', authMiddleware, requirePermission('orders.view'), async (req, res) => {
  res.json(await prisma.order.findMany({ orderBy: { created_at: 'desc' } }));
});

router.post('/', authMiddleware, requirePermission('orders.manage'), async (req, res) => {
  const { customer_name, request, notes } = req.body;
  if (!customer_name || !request)
    return res.status(400).json({ message: 'customer_name and request required' });

  const order = await prisma.order.create({
    data: {
      customer_name: customer_name.trim(),
      request: request.trim(),
      notes: notes?.trim() || null,
      user_id: parseInt(req.user.id, 10),
      status: 'pending',
    },
  });
  res.json(order);
});

router.put('/:id', authMiddleware, requirePermission('orders.manage'), async (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  if (isNaN(orderId)) return res.status(400).json({ message: 'Invalid order ID' });
  try {
    const order = await prisma.order.update({
      where: { id: orderId },
      data: req.body,
    });
    res.json(order);
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ message: 'Order not found' });
    throw err;
  }
});

router.delete('/:id', authMiddleware, requirePermission('orders.manage'), async (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  if (isNaN(orderId)) return res.status(400).json({ message: 'Invalid order ID' });
  try {
    await prisma.order.delete({ where: { id: orderId } });
    res.json({ success: true });
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ message: 'Order not found' });
    throw err;
  }
});

module.exports = router;
