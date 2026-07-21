const express = require('express');
const { v4: uuidv4 } = require('uuid');
const prisma = require('../db');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

router.get('/', authMiddleware, async (req, res) => {
  const customers = await prisma.customer.findMany({ orderBy: { name: 'asc' } });
  res.json(customers);
});

router.get('/:id', authMiddleware, async (req, res) => {
  const customer = await prisma.customer.findUnique({ where: { id: req.params.id } });
  if (!customer) return res.status(404).json({ message: 'Customer not found' });
  res.json(customer);
});

router.post('/', authMiddleware, async (req, res) => {
  const { name, phone, total_debt = 0, monthly_installment = 0 } = req.body;
  if (!name) return res.status(400).json({ message: 'Name required' });

  const customer = await prisma.customer.create({
    data: {
      id: uuidv4(),
      name: name.trim(),
      phone: phone?.trim() || null,
      total_debt,
      monthly_installment: parseFloat(monthly_installment || 0),
    },
  });
  res.json(customer);
});

router.put('/:id', authMiddleware, async (req, res) => {
  const { name, phone, total_debt, monthly_installment } = req.body;
  try {
    const customer = await prisma.customer.update({
      where: { id: req.params.id },
      data: {
        ...(name !== undefined ? { name: name.trim() } : {}),
        ...(phone !== undefined ? { phone: phone?.trim() || null } : {}),
        ...(total_debt !== undefined ? { total_debt } : {}),
        ...(monthly_installment !== undefined ? { monthly_installment: parseFloat(monthly_installment || 0) } : {}),
      },
    });
    res.json(customer);
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ message: 'Customer not found' });
    throw err;
  }
});

router.delete('/:id', authMiddleware, async (req, res) => {
  await prisma.customer.delete({ where: { id: req.params.id } });
  res.json({ success: true });
});

router.get('/:id/transactions', authMiddleware, async (req, res) => {
  const txs = await prisma.customerTransaction.findMany({
    where: { customer_id: req.params.id },
    include: { user: { select: { username: true, full_name: true } } },
    orderBy: { created_at: 'desc' },
  });

  // Find all return transaction IDs from the transactions
  const returnIds = txs
    .filter(tx => tx.type === 'return_refund' && tx.reference_id)
    .map(tx => tx.reference_id);

  const returnTxs = await prisma.returnTransaction.findMany({
    where: { id: { in: returnIds } },
    select: { id: true, invoice_id: true }
  });

  const returnToInvoiceMap = new Map(returnTxs.map(r => [r.id, r.invoice_id]));

  res.json(txs.map((tx) => {
    let invoiceId = null;
    if (tx.type === 'purchase_on_credit' || tx.type === 'payment_installment') {
      invoiceId = tx.reference_id; // For credit purchases and down payments, reference_id is the invoice ID
    } else if (tx.type === 'return_refund' && tx.reference_id) {
      invoiceId = returnToInvoiceMap.get(tx.reference_id) || null;
    }

    return {
      id: tx.id,
      customer_id: tx.customer_id,
      amount: tx.amount,
      type: tx.type,
      note: tx.note,
      reference_id: tx.reference_id,
      invoice_id: invoiceId,
      performed_by: tx.performed_by,
      created_at: tx.created_at,
      performed_by_user: tx.user ? { username: tx.user.username, full_name: tx.user.full_name } : null,
    };
  }));
});

router.post('/:id/transactions', authMiddleware, async (req, res) => {
  const { amount, type, note, reference_id } = req.body;
  const customerId = req.params.id;

  const [transaction] = await prisma.$transaction([
    prisma.customerTransaction.create({
      data: {
        id: uuidv4(),
        customer_id: customerId,
        amount,
        type,
        note: note?.trim() || null,
        reference_id: reference_id || null,
        performed_by: req.user.id,
      },
    }),
    prisma.customer.update({
      where: { id: customerId },
      data: {
        total_debt: {
          increment: type === 'purchase_on_credit' ? amount : -amount,
        },
      },
    }),
  ]);

  // Clamp total_debt to 0 (no negative debt)
  await prisma.customer.updateMany({
    where: { id: customerId, total_debt: { lt: 0 } },
    data: { total_debt: 0 },
  });

  res.json(transaction);
});

module.exports = router;
