const express = require('express');
const prisma = require('../db');
const { authMiddleware, requirePermission } = require('../middleware/auth');

const router = express.Router();

router.get('/', authMiddleware, requirePermission('expenses.view'), async (req, res) => {
  const { start, end } = req.query;

  const expenses = await prisma.expense.findMany({
    where: start && end ? { date: { gte: new Date(start), lte: new Date(end) } } : undefined,
    include: {
      purchase_invoice: { include: { items: true } },
    },
    orderBy: { date: 'desc' },
  });

  res.json(expenses.map((exp) => ({
    id: exp.id,
    title: exp.title,
    description: exp.description,
    amount: exp.amount,
    date: exp.date,
    type: exp.type,
    user_id: exp.user_id,
    created_at: exp.created_at,
    purchase_invoice: exp.purchase_invoice
      ? {
          id: exp.purchase_invoice.id,
          supplier_name: exp.purchase_invoice.supplier_name,
          items: exp.purchase_invoice.items,
        }
      : undefined,
  })));
});

router.post('/', authMiddleware, requirePermission('expenses.manage'), async (req, res) => {
  const { title, description, amount, date, type } = req.body;
  if (!title || amount === undefined) return res.status(400).json({ message: 'Title and amount required' });

  const expense = await prisma.expense.create({
    data: {
      title,
      description: description || null,
      amount,
      date: date ? new Date(date) : new Date(),
      type: type || 'other',
      user_id: parseInt(req.user.id, 10),
    },
  });
  res.json(expense);
});

router.post('/purchase', authMiddleware, requirePermission('expenses.manage'), async (req, res) => {
  const { title, description, supplier_name, items } = req.body;
  if (!items || items.length === 0) return res.status(400).json({ message: 'Items required' });

  const totalAmount = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
  const userId = parseInt(req.user.id, 10);

  const expense = await prisma.$transaction(async (tx) => {
    const created = await tx.expense.create({
      data: {
        title,
        description: description || null,
        amount: totalAmount,
        type: 'purchase',
        user_id: userId,
        purchase_invoice: {
          create: {
            supplier_name: supplier_name || null,
            items: {
              create: items.map((item) => ({
                product_id: item.product_id ? parseInt(item.product_id, 10) : null,
                product_name: item.product_name,
                quantity: item.quantity,
                unit_price: item.unit_price,
              })),
            },
          },
        },
      },
    });

    // Update product stock and buy_price for linked products
    for (const item of items) {
      if (item.product_id) {
        const pId = parseInt(item.product_id, 10);
        if (!isNaN(pId)) {
          await tx.product.update({
            where: { id: pId },
            data: { stock: { increment: item.quantity }, buy_price: item.unit_price },
          });
        }
      }
    }

    return created;
  });

  res.json(expense);
});

router.put('/:id', authMiddleware, requirePermission('expenses.manage'), async (req, res) => {
  const expenseId = parseInt(req.params.id, 10);
  if (isNaN(expenseId)) return res.status(400).json({ message: 'Invalid expense ID' });
  const { title, description, amount, date } = req.body;
  try {
    const updated = await prisma.expense.update({
      where: { id: expenseId },
      data: {
        ...(title !== undefined ? { title } : {}),
        ...(description !== undefined ? { description: description || null } : {}),
        ...(amount !== undefined ? { amount } : {}),
        ...(date !== undefined ? { date: new Date(date) } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ message: 'Expense not found' });
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

router.delete('/:id', authMiddleware, requirePermission('expenses.manage'), async (req, res) => {
  const expenseId = parseInt(req.params.id, 10);
  if (isNaN(expenseId)) return res.status(400).json({ message: 'Invalid expense ID' });
  try {
    await prisma.expense.delete({ where: { id: expenseId } });
    res.json({ success: true });
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ message: 'Expense not found' });
    throw err;
  }
});

module.exports = router;
