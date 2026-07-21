const express = require('express');
const prisma = require('../db');
const { authMiddleware, adminMiddleware } = require('../middleware/auth');

const router = express.Router();

router.get('/stats', authMiddleware, adminMiddleware, async (req, res) => {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  const [invoices, expenseAgg, debtAgg, invoiceItems] = await Promise.all([
    prisma.invoice.findMany({
      where: { created_at: { gte: start, lte: end } },
      select: { total_amount: true, is_credit: true, down_payment: true, payment_status: true },
    }),
    prisma.expense.aggregate({
      where: { date: { gte: start, lte: end } },
      _sum: { amount: true },
    }),
    prisma.customer.aggregate({ _sum: { total_debt: true } }),
    prisma.invoiceItem.findMany({
      where: { invoice: { created_at: { gte: start, lte: end } } },
      select: { price: true, cost: true, quantity: true },
    }),
  ]);

  const totalSales = invoices.reduce((s, i) => s + i.total_amount, 0);
  const creditInvoicesCount = invoices.filter((i) => i.is_credit).length;
  const totalExpenses = expenseAgg._sum.amount || 0;
  const grossProfit = invoiceItems.reduce((s, item) => s + (item.price - item.cost) * item.quantity, 0);

  // Cash flow components
  const cashSalesPaid = invoices.filter((i) => !i.is_credit && i.payment_status === 'paid').reduce((s, i) => s + i.total_amount, 0);
  const downPayments = invoices.filter((i) => i.is_credit).reduce((s, i) => s + i.down_payment, 0);
  const actualCashCollected = cashSalesPaid + downPayments;

  res.json({
    totalSales,
    totalExpenses,
    netProfit: grossProfit - totalExpenses,
    totalDebt: debtAgg._sum.total_debt || 0,
    invoicesCount: creditInvoicesCount,
    actualCashCollected,
  });
});

router.get('/recent-transactions', authMiddleware, async (req, res) => {
  const limit = parseInt(req.query.limit) || 10;

  const [invoices, payments] = await Promise.all([
    prisma.invoice.findMany({
      take: limit,
      orderBy: { created_at: 'desc' },
      select: { id: true, total_amount: true, is_credit: true, created_at: true, customer_name: true, customer: { select: { name: true } } },
    }),
    prisma.customerTransaction.findMany({
      where: { type: 'payment_installment' },
      take: limit,
      orderBy: { created_at: 'desc' },
      select: { id: true, amount: true, created_at: true, customer: { select: { name: true } } },
    }),
  ]);

  const all = [
    ...invoices.map((inv) => ({
      id: inv.id, type: 'invoice', amount: inv.total_amount,
      created_at: inv.created_at, is_credit: inv.is_credit,
      customer_name: inv.customer?.name || inv.customer_name,
    })),
    ...payments.map((pay) => ({
      id: pay.id, type: 'payment', amount: pay.amount,
      created_at: pay.created_at, customer_name: pay.customer?.name,
    })),
  ];

  res.json(all.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, limit));
});

module.exports = router;
