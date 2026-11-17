const express = require("express");
const prisma = require("../db");
const { authMiddleware, adminMiddleware } = require("../middleware/auth");

const router = express.Router();

router.get("/stats", authMiddleware, adminMiddleware, async (req, res) => {
  const { start, end } = req.query;
  if (!start || !end)
    return res.status(400).json({ message: "start and end required" });

  const startDate = new Date(start);
  const endDate = new Date(end);

  const [invoices, expenseAgg, debtAgg, invoiceItems] = await Promise.all([
    prisma.invoice.findMany({
      where: { created_at: { gte: startDate, lte: endDate } },
      select: {
        total_amount: true,
        is_credit: true,
        down_payment: true,
        payment_status: true,
      },
    }),
    prisma.expense.aggregate({
      where: { date: { gte: startDate, lte: endDate } },
      _sum: { amount: true },
    }),
    prisma.customer.aggregate({ _sum: { total_debt: true } }),
    prisma.invoiceItem.findMany({
      where: { invoice: { created_at: { gte: startDate, lte: endDate } } },
      select: { price: true, cost: true, quantity: true },
    }),
  ]);

  let totalSales = 0,
    cashSales = 0,
    creditSales = 0,
    delayedCashSales = 0,
    downPayments = 0;
  for (const inv of invoices) {
    totalSales += inv.total_amount;
    if (inv.is_credit) {
      creditSales += inv.total_amount;
      downPayments += inv.down_payment;
    } else {
      if (
        inv.payment_status === "paid" ||
        inv.payment_status?.startsWith("paid")
      ) {
        cashSales += inv.total_amount;
      } else {
        delayedCashSales += inv.total_amount;
      }
    }
  }

  const totalExpenses = expenseAgg._sum.amount || 0;
  const grossProfit = invoiceItems.reduce(
    (s, item) => s + (item.price - item.cost) * item.quantity,
    0,
  );

  res.json({
    totalSales,
    cashSales,
    creditSales,
    delayedCashSales,
    downPayments,
    invoicesCount: invoices.length,
    grossProfit,
    totalExpenses,
    netProfit: grossProfit - totalExpenses,
    totalDebt: debtAgg._sum.total_debt || 0,
  });
});

router.get(
  "/top-products",
  authMiddleware,
  adminMiddleware,
  async (req, res) => {
    const { start, end, limit = 5 } = req.query;
    if (!start || !end)
      return res.status(400).json({ message: "start and end required" });

    const startDate = new Date(start);
    const endDate = new Date(end);

    const [items, returns] = await Promise.all([
      prisma.invoiceItem.findMany({
        where: {
          product_id: { not: null },
          invoice: { created_at: { gte: startDate, lte: endDate } },
        },
        select: {
          product_id: true,
          quantity: true,
          price: true,
          product: { select: { name: true } },
        },
      }),
      prisma.returnItem.findMany({
        where: {
          product_id: { not: null },
          return_transaction: { created_at: { gte: startDate, lte: endDate } },
        },
        select: {
          product_id: true,
          quantity: true,
          price: true,
        },
      }),
    ]);

    const productMap = new Map();
    for (const item of items) {
      const key = item.product_id;
      const entry = productMap.get(key) ?? {
        id: key,
        name: item.product?.name,
        totalQuantity: 0,
        totalAmount: 0,
      };
      entry.totalQuantity += item.quantity;
      entry.totalAmount += item.price * item.quantity;
      productMap.set(key, entry);
    }

    for (const ret of returns) {
      const key = ret.product_id;
      if (productMap.has(key)) {
        const entry = productMap.get(key);
        entry.totalQuantity = Math.max(0, entry.totalQuantity - ret.quantity);
        entry.totalAmount = Math.max(
          0,
          entry.totalAmount - ret.price * ret.quantity,
        );
      }
    }

    const rows = [...productMap.values()]
      .sort((a, b) => b.totalAmount - a.totalAmount)
      .slice(0, parseInt(limit));

    res.json(rows);
  },
);

router.get(
  "/top-debtors",
  authMiddleware,
  adminMiddleware,
  async (req, res) => {
    const limit = parseInt(req.query.limit) || 5;
    const debtors = await prisma.customer.findMany({
      where: { total_debt: { gt: 0 } },
      orderBy: { total_debt: "desc" },
      take: limit,
      select: { id: true, name: true, total_debt: true },
    });
    res.json(
      debtors.map((d) => ({ id: d.id, name: d.name, totalDebt: d.total_debt })),
    );
  },
);

router.get("/product-sales-stats", authMiddleware, async (req, res) => {
  const [allItems, allReturns] = await Promise.all([
    prisma.invoiceItem.findMany({
      where: { product_id: { not: null } },
      select: {
        product_id: true,
        quantity: true,
        price: true,
        product: { select: { name: true } },
      },
    }),
    prisma.returnItem.findMany({
      where: { product_id: { not: null } },
      select: {
        product_id: true,
        quantity: true,
        price: true,
      },
    }),
  ]);

  const productMap = new Map();
  for (const item of allItems) {
    const key = item.product_id;
    const entry = productMap.get(key) ?? {
      productId: key,
      productName: item.product?.name,
      totalQuantity: 0,
      totalAmount: 0,
    };
    entry.totalQuantity += item.quantity;
    entry.totalAmount += item.price * item.quantity;
    productMap.set(key, entry);
  }

  for (const ret of allReturns) {
    const key = ret.product_id;
    if (productMap.has(key)) {
      const entry = productMap.get(key);
      entry.totalQuantity = Math.max(0, entry.totalQuantity - ret.quantity);
      entry.totalAmount = Math.max(
        0,
        entry.totalAmount - ret.price * ret.quantity,
      );
    }
  }

  res.json([...productMap.values()]);
});

router.get(
  "/overdue-customers",
  authMiddleware,
  adminMiddleware,
  async (req, res) => {
    const threshold = parseInt(req.query.days) || 30;

    const customers = await prisma.customer.findMany({
      where: { total_debt: { gt: 0 } },
    });

    if (customers.length === 0) {
      return res.json([]);
    }

    const customerIds = customers.map((c) => c.id);

    const [lastPayments, lastCreditPurchases] = await Promise.all([
      prisma.customerTransaction.findMany({
        where: {
          customer_id: { in: customerIds },
          type: "payment_installment",
        },
        orderBy: { created_at: "desc" },
        select: { customer_id: true, created_at: true },
        distinct: ["customer_id"],
      }),
      prisma.customerTransaction.findMany({
        where: {
          customer_id: { in: customerIds },
          type: "purchase_on_credit",
        },
        orderBy: { created_at: "desc" },
        select: { customer_id: true, created_at: true },
        distinct: ["customer_id"],
      }),
    ]);

    const lastPaymentMap = new Map(
      lastPayments.map((p) => [p.customer_id, p.created_at]),
    );
    const lastCreditMap = new Map(
      lastCreditPurchases.map((c) => [c.customer_id, c.created_at]),
    );
    const now = new Date();

    const result = customers
      .map((customer) => {
        const lastPaymentDate = lastPaymentMap.get(customer.id) ?? null;
        const lastCreditDate = lastCreditMap.get(customer.id) ?? null;

        let referenceDate;
        if (lastPaymentDate && lastCreditDate) {
          referenceDate =
            lastCreditDate > lastPaymentDate ? lastCreditDate : lastPaymentDate;
        } else if (lastPaymentDate) {
          referenceDate = lastPaymentDate;
        } else if (lastCreditDate) {
          referenceDate = lastCreditDate;
        } else {
          referenceDate = customer.created_at;
        }

        const daysDiff = Math.max(
          0,
          Math.floor(
            (now.getTime() - new Date(referenceDate).getTime()) /
              (1000 * 60 * 60 * 24),
          ),
        );

        return {
          ...customer,
          last_payment_date: lastPaymentDate
            ? lastPaymentDate.toISOString()
            : null,
          days_overdue: daysDiff,
        };
      })
      .filter((c) => c.days_overdue >= threshold)
      .sort((a, b) => b.days_overdue - a.days_overdue);

    res.json(result);
  },
);

module.exports = router;
