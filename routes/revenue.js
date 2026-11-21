const express = require('express');
const prisma = require('../db');
const { authMiddleware, requirePermission } = require('../middleware/auth');

const router = express.Router();

router.get('/', authMiddleware, requirePermission('revenue.view'), async (req, res) => {
  const { start, end } = req.query;

  const now = new Date();
  const startDate = start
    ? new Date(start)
    : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const endDate = end
    ? new Date(end)
    : new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        23,
        59,
        59,
        999,
      );

  try {
    // 1. Fetch cash invoices that were paid within the date range
    const paidCashInvoices = await prisma.invoice.findMany({
      where: {
        is_credit: false,
        payment_status: { startsWith: 'paid' },
        created_at: { gte: startDate, lte: endDate },
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        user: { select: { id: true, username: true, full_name: true } },
        returns: { select: { total_refund: true } },
      },
      orderBy: { created_at: 'desc' },
    });

    // 2. Fetch customer installment payments & down payments within the date range
    const customerPayments = await prisma.customerTransaction.findMany({
      where: {
        type: 'payment_installment',
        created_at: { gte: startDate, lte: endDate },
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        user: { select: { id: true, username: true, full_name: true } },
      },
      orderBy: { created_at: 'desc' },
    });

    // Format paid cash invoices as revenue items
    const invoiceRevenueItems = paidCashInvoices.map((inv) => {
      const returnsSum =
        inv.returns?.reduce((s, r) => s + r.total_refund, 0) || 0;
      const netAmount = Math.max(0, inv.total_amount - returnsSum);

      let method = 'cash';
      if (inv.payment_status?.startsWith('paid:')) {
        method = inv.payment_status.split(':')[1] || 'cash';
      }

      return {
        id: `inv-${inv.id}`,
        raw_id: inv.id,
        source: 'invoice',
        category: 'cash_sale',
        category_label: 'بيع نقدي',
        amount: netAmount,
        original_amount: inv.total_amount,
        returned_amount: returnsSum,
        payment_method: method,
        customer_id: inv.customer_id,
        customer_name: inv.customer?.name || inv.customer_name || 'عميل نقدي',
        created_at: inv.created_at,
        reference_id: String(inv.id),
        user_name: inv.user?.full_name || inv.user?.username || null,
        note: `فاتورة مبيعات نقدية #${inv.id}`,
      };
    });

    // Format customer transactions as revenue items
    const paymentRevenueItems = customerPayments.map((pay) => {
      const isDownPayment = Boolean(pay.reference_id);
      return {
        id: `pay-${pay.id}`,
        raw_id: pay.id,
        source: 'customer_transaction',
        category: isDownPayment ? 'down_payment' : 'installment',
        category_label: isDownPayment ? 'دفعة مقدم' : 'سداد قسط',
        amount: pay.amount,
        original_amount: pay.amount,
        returned_amount: 0,
        payment_method: pay.payment_method || 'cash',
        customer_id: pay.customer_id,
        customer_name: pay.customer?.name || 'عميل',
        created_at: pay.created_at,
        reference_id: pay.reference_id,
        user_name: pay.user?.full_name || pay.user?.username || null,
        note:
          pay.note ||
          (isDownPayment
            ? `دفعة مقدم لفاتورة #${pay.reference_id}`
            : `سداد قسط حساب عميل`),
      };
    });

    // Merge and sort all items chronologically (newest first)
    const allItems = [...invoiceRevenueItems, ...paymentRevenueItems].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );

    // Compute summary breakdown
    let totalCollected = 0;
    const byMethod = { cash: 0, wallet: 0, instapay: 0 };
    const byCategory = { cash_sale: 0, installment: 0, down_payment: 0 };

    for (const item of allItems) {
      totalCollected += item.amount;

      if (item.payment_method === 'wallet') byMethod.wallet += item.amount;
      else if (item.payment_method === 'instapay') byMethod.instapay += item.amount;
      else byMethod.cash += item.amount;

      if (item.category === 'installment') byCategory.installment += item.amount;
      else if (item.category === 'down_payment') byCategory.down_payment += item.amount;
      else byCategory.cash_sale += item.amount;
    }

    res.json({
      items: allItems,
      summary: {
        total_collected: totalCollected,
        by_method: byMethod,
        by_category: byCategory,
        total_count: allItems.length,
      },
    });
  } catch (err) {
    console.error('Error fetching revenue:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
