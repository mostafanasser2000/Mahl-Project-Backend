const express = require("express");
const prisma = require("../db");
const { authMiddleware, requirePermission, requireAnyPermission } = require("../middleware/auth");

const router = express.Router();

router.get("/", authMiddleware, requireAnyPermission(["customers.view", "pos.view"]), async (req, res) => {
  const customers = await prisma.customer.findMany({ orderBy: { id: "asc" } });
  res.json(customers);
});

router.get("/:id", authMiddleware, requireAnyPermission(["customers.view", "pos.view"]), async (req, res) => {
  const customerId = parseInt(req.params.id, 10);
  if (isNaN(customerId))
    return res.status(400).json({ message: "Invalid customer ID" });
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
  });
  if (!customer) return res.status(404).json({ message: "Customer not found" });
  res.json(customer);
});

router.post("/", authMiddleware, requirePermission("customers.manage"), async (req, res) => {
  const {
    name,
    phone,
    total_debt = 0,
    monthly_installment = 0,
    ledger_page,
    ledger_type,
  } = req.body;
  if (!name) return res.status(400).json({ message: "Name required" });

  const customer = await prisma.customer.create({
    data: {
      name: name.trim(),
      phone: phone?.trim() || null,
      total_debt,
      monthly_installment: parseFloat(monthly_installment || 0),
      ledger_page: ledger_page ? String(ledger_page).trim() : null,
      ledger_type: ledger_type ? String(ledger_type).trim() : "الجديد",
    },
  });
  res.json(customer);
});

router.post("/batch", authMiddleware, requirePermission("customers.manage"), async (req, res) => {
  const { names } = req.body;
  if (!Array.isArray(names)) {
    return res.status(400).json({ message: "names array is required" });
  }

  const cleanedNames = names
    .map((n) => (typeof n === "string" ? n.trim() : ""))
    .filter((n) => n.length > 0);

  if (cleanedNames.length === 0) {
    return res.status(400).json({ message: "No valid customer names provided" });
  }

  const existingCustomers = await prisma.customer.findMany({
    select: { name: true },
  });
  const seen = new Set(existingCustomers.map((c) => c.name.trim().toLowerCase()));

  const uniqueNewNames = [];
  let skippedCount = 0;
  for (const name of cleanedNames) {
    const key = name.toLowerCase();
    if (seen.has(key)) {
      skippedCount += 1;
      continue;
    }
    seen.add(key);
    uniqueNewNames.push(name);
  }

  if (uniqueNewNames.length > 0) {
    await prisma.$transaction(
      uniqueNewNames.map((name) =>
        prisma.customer.create({
          data: {
            name,
            phone: null,
            total_debt: 0,
            monthly_installment: 0,
            ledger_page: null,
            ledger_type: "الجديد",
          },
        }),
      ),
    );
  }

  res.json({
    createdCount: uniqueNewNames.length,
    skippedCount,
    totalProcessed: cleanedNames.length,
  });
});

router.put("/:id", authMiddleware, requirePermission("customers.manage"), async (req, res) => {
  const customerId = parseInt(req.params.id, 10);
  if (isNaN(customerId))
    return res.status(400).json({ message: "Invalid customer ID" });
  const {
    name,
    phone,
    total_debt,
    monthly_installment,
    ledger_page,
    ledger_type,
  } = req.body;
  try {
    const customer = await prisma.customer.update({
      where: { id: customerId },
      data: {
        ...(name !== undefined ? { name: name.trim() } : {}),
        ...(phone !== undefined ? { phone: phone?.trim() || null } : {}),
        ...(total_debt !== undefined ? { total_debt } : {}),
        ...(monthly_installment !== undefined
          ? { monthly_installment: parseFloat(monthly_installment || 0) }
          : {}),
        ...(ledger_page !== undefined
          ? { ledger_page: ledger_page ? String(ledger_page).trim() : null }
          : {}),
        ...(ledger_type !== undefined
          ? { ledger_type: ledger_type ? String(ledger_type).trim() : "الجديد" }
          : {}),
      },
    });
    res.json(customer);
  } catch (err) {
    if (err.code === "P2025")
      return res.status(404).json({ message: "Customer not found" });
    throw err;
  }
});

router.delete("/:id", authMiddleware, requirePermission("customers.manage"), async (req, res) => {
  const customerId = parseInt(req.params.id, 10);
  if (isNaN(customerId))
    return res.status(400).json({ message: "Invalid customer ID" });
  try {
    await prisma.customer.delete({ where: { id: customerId } });
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025")
      return res.status(404).json({ message: "Customer not found" });
    throw err;
  }
});

router.get("/:id/transactions", authMiddleware, requirePermission("customers.view"), async (req, res) => {
  const customerId = parseInt(req.params.id, 10);
  if (isNaN(customerId))
    return res.status(400).json({ message: "Invalid customer ID" });
  const txs = await prisma.customerTransaction.findMany({
    where: { customer_id: customerId },
    include: { user: { select: { username: true, full_name: true } } },
    orderBy: { created_at: "desc" },
  });

  // Find all return transaction IDs from the transactions
  const returnIds = txs
    .filter((tx) => tx.type === "return_refund" && tx.reference_id)
    .map((tx) => parseInt(tx.reference_id, 10))
    .filter((id) => !isNaN(id));

  const returnTxs =
    returnIds.length > 0
      ? await prisma.returnTransaction.findMany({
          where: { id: { in: returnIds } },
          select: { id: true, invoice_id: true },
        })
      : [];

  const returnToInvoiceMap = new Map(
    returnTxs.map((r) => [String(r.id), r.invoice_id]),
  );

  res.json(
    txs.map((tx) => {
      let invoiceId = null;
      if (
        tx.type === "purchase_on_credit" ||
        tx.type === "payment_installment"
      ) {
        invoiceId = tx.reference_id ? parseInt(tx.reference_id, 10) : null;
      } else if (tx.type === "return_refund" && tx.reference_id) {
        invoiceId = returnToInvoiceMap.get(String(tx.reference_id)) || null;
      }

      return {
        id: tx.id,
        customer_id: tx.customer_id,
        amount: tx.amount,
        type: tx.type,
        payment_method: tx.payment_method || "cash",
        note: tx.note,
        reference_id: tx.reference_id,
        invoice_id: invoiceId,
        performed_by: tx.performed_by,
        created_at: tx.created_at,
        performed_by_user: tx.user
          ? { username: tx.user.username, full_name: tx.user.full_name }
          : null,
      };
    }),
  );
});

router.post("/:id/transactions", authMiddleware, requireAnyPermission(["customers.payment", "pos.view"]), async (req, res) => {
  const customerId = parseInt(req.params.id, 10);
  if (isNaN(customerId))
    return res.status(400).json({ message: "Invalid customer ID" });
  const { amount, type, note, reference_id, payment_method, paymentMethod } =
    req.body;
  const rawPaymentMethod = payment_method || paymentMethod;

  let cleanPaymentMethod = "cash";
  if (rawPaymentMethod) {
    const pm = String(rawPaymentMethod).trim().toLowerCase();
    if (pm === "wallet" || pm === "محفظة") cleanPaymentMethod = "wallet";
    else if (
      pm === "instapay" ||
      pm === "انستا باى" ||
      pm === "انستاباي" ||
      pm === "انستا باي"
    )
      cleanPaymentMethod = "instapay";
    else cleanPaymentMethod = "cash";
  }

  const [transaction] = await prisma.$transaction([
    prisma.customerTransaction.create({
      data: {
        customer_id: customerId,
        amount,
        type,
        payment_method: cleanPaymentMethod,
        note: note?.trim() || null,
        reference_id: reference_id ? String(reference_id) : null,
        performed_by: req.user.id ? parseInt(req.user.id, 10) : null,
      },
    }),
    prisma.customer.update({
      where: { id: customerId },
      data: {
        total_debt: {
          increment: type === "purchase_on_credit" ? amount : -amount,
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
