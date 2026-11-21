const express = require("express");
const prisma = require("../db");
const { authMiddleware, requirePermission, requireAnyPermission } = require("../middleware/auth");

const router = express.Router();

router.get("/", authMiddleware, requireAnyPermission(["invoices.view", "pos.view"]), async (req, res) => {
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

  const invoices = await prisma.invoice.findMany({
    where: { created_at: { gte: startDate, lte: endDate } },
    include: {
      customer: { select: { name: true } },
      items: {
        include: {
          product: { select: { name: true, barcode: true, sku: true } },
        },
      },
      returns: { include: { items: true } },
    },
    orderBy: { created_at: "desc" },
  });

  res.json(
    invoices.map((inv) => ({
      id: inv.id,
      created_at: inv.created_at,
      updated_at: inv.updated_at,
      total_amount: inv.total_amount,
      is_credit: inv.is_credit,
      customer_id: inv.customer_id,
      customer_name: inv.customer_name,
      user_id: inv.user_id,
      customer: inv.customer,
      down_payment: inv.down_payment,
      payment_status: inv.payment_status,
      payment_method: inv.payment_status?.startsWith("paid:")
        ? inv.payment_status.split(":")[1]
        : inv.payment_status?.startsWith("paid")
          ? "cash"
          : null,
      returns: inv.returns,
      invoice_items: inv.items.map((item) => ({
        id: item.id,
        quantity: item.quantity,
        price: item.price,
        cost: item.cost,
        product_id: item.product_id,
        product: item.product
          ? {
              name: item.product.name,
              barcode: item.product.barcode || item.product.sku || null,
            }
          : null,
      })),
    })),
  );
});

router.post("/", authMiddleware, requirePermission("pos.view"), async (req, res) => {
  const {
    items,
    isCredit,
    customerId,
    customerName,
    userId,
    downPayment,
    paymentStatus,
    payment_method,
    paymentMethod,
    down_payment_method,
    downPaymentMethod,
  } = req.body;
  if (!items || items.length === 0)
    return res.status(400).json({ message: "Items required" });

  const finalDownPayment = parseFloat(downPayment || 0);
  const rawPaymentMethod = payment_method || paymentMethod || down_payment_method || downPaymentMethod;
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

  let finalPaymentStatus = paymentStatus || "paid";
  if (!isCredit) {
    if (finalPaymentStatus === "pending") {
      finalPaymentStatus = "pending";
    } else {
      finalPaymentStatus = `paid:${cleanPaymentMethod}`;
    }
  } else {
    finalPaymentStatus = "paid";
  }

  const totalAmount = items.reduce((sum, item) => {
    const price = isCredit
      ? item.product.sell_price_credit
      : item.product.sell_price_cash;
    return sum + price * item.quantity;
  }, 0);

  const parsedUserId = userId
    ? parseInt(userId, 10)
    : parseInt(req.user.id, 10);
  const parsedCustomerId =
    isCredit && customerId ? parseInt(customerId, 10) : null;

  const invoice = await prisma.$transaction(async (tx) => {
    const created = await tx.invoice.create({
      data: {
        user_id: parsedUserId,
        customer_id: parsedCustomerId,
        customer_name: customerName || null,
        is_credit: isCredit,
        down_payment: finalDownPayment,
        payment_status: finalPaymentStatus,
        total_amount: totalAmount,
        items: {
          create: items.map((item) => ({
            product_id: item.product?.id ? parseInt(item.product.id, 10) : null,
            quantity: item.quantity,
            price: isCredit
              ? item.product.sell_price_credit
              : item.product.sell_price_cash,
            cost: item.product.buy_price,
          })),
        },
      },
    });

    // Update stock for each product
    for (const item of items) {
      if (item.product?.id) {
        await tx.product.update({
          where: { id: parseInt(item.product.id, 10) },
          data: { stock: { decrement: item.quantity } },
        });
      }
    }

    // Credit sale: update customer debt and create transaction
    if (isCredit && parsedCustomerId) {
      const netDebt = totalAmount - finalDownPayment;
      await tx.customer.update({
        where: { id: parsedCustomerId },
        data: { total_debt: { increment: netDebt } },
      });

      // Log the credit purchase
      await tx.customerTransaction.create({
        data: {
          customer_id: parsedCustomerId,
          amount: totalAmount,
          type: "purchase_on_credit",
          reference_id: String(created.id),
          note: "#" + created.id,
          performed_by: parsedUserId,
        },
      });

      // Log the down payment if exists
      if (finalDownPayment > 0) {
        await tx.customerTransaction.create({
          data: {
            customer_id: parsedCustomerId,
            amount: finalDownPayment,
            type: "payment_installment",
            payment_method: cleanPaymentMethod,
            reference_id: String(created.id),
            note: "دفعة مقدم لفاتورة رقم #" + created.id,
            performed_by: parsedUserId,
          },
        });
      }
    }

    return created;
  });

  res.json(invoice);
});

// Confirm delayed cash payment with payment method
router.put("/:id/confirm-payment", authMiddleware, requireAnyPermission(["invoices.view", "pos.view", "customers.payment"]), async (req, res) => {
  const invoiceId = parseInt(req.params.id, 10);
  if (isNaN(invoiceId))
    return res.status(400).json({ message: "Invalid invoice ID" });
  try {
    const rawPaymentMethod =
      req.body.payment_method || req.body.paymentMethod;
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

    const updated = await prisma.invoice.update({
      where: { id: invoiceId },
      data: { payment_status: `paid:${cleanPaymentMethod}` },
    });
    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// Get customer installment payments in date range for revenue page
router.get("/payments", authMiddleware, requireAnyPermission(["invoices.view", "revenue.view"]), async (req, res) => {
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
    const payments = await prisma.customerTransaction.findMany({
      where: {
        type: "payment_installment",
        created_at: { gte: startDate, lte: endDate },
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        user: { select: { id: true, username: true, full_name: true } },
      },
      orderBy: { created_at: "desc" },
    });

    res.json(
      payments.map((p) => ({
        id: p.id,
        customer_id: p.customer_id,
        customer_name: p.customer?.name || "عميل",
        amount: p.amount,
        payment_method: p.payment_method || "cash",
        note: p.note,
        reference_id: p.reference_id,
        created_at: p.created_at,
        user_name: p.user?.full_name || p.user?.username || null,
      })),
    );
  } catch (err) {
    console.error("Error fetching payments:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// Get single invoice details
router.get("/:id", authMiddleware, requireAnyPermission(["invoices.view", "pos.view"]), async (req, res) => {
  const invoiceId = parseInt(req.params.id, 10);
  if (isNaN(invoiceId))
    return res.status(400).json({ message: "Invalid invoice ID" });
  try {
    const invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        user: true,
        customer: true,
        items: {
          include: {
            product: true,
          },
        },
        returns: {
          include: {
            items: true,
          },
        },
      },
    });
    if (!invoice) return res.status(404).json({ message: "Invoice not found" });
    res.json({
      id: invoice.id,
      created_at: invoice.created_at,
      updated_at: invoice.updated_at,
      total_amount: invoice.total_amount,
      is_credit: invoice.is_credit,
      customer_id: invoice.customer_id,
      customer_name: invoice.customer_name,
      user_id: invoice.user_id,
      customer: invoice.customer,
      down_payment: invoice.down_payment,
      payment_status: invoice.payment_status,
      payment_method: invoice.payment_status?.startsWith("paid:")
        ? invoice.payment_status.split(":")[1]
        : invoice.payment_status?.startsWith("paid")
          ? "cash"
          : null,
      returns: invoice.returns,
      invoice_items: invoice.items.map((item) => ({
        id: item.id,
        quantity: item.quantity,
        price: item.price,
        cost: item.cost,
        product_id: item.product_id,
        product: item.product,
      })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// Process Returns
router.post("/:id/returns", authMiddleware, requirePermission("invoices.return"), async (req, res) => {
  const invoiceId = parseInt(req.params.id, 10);
  if (isNaN(invoiceId))
    return res.status(400).json({ message: "Invalid invoice ID" });
  const { items } = req.body; // Array of { product_id, product_name, quantity, price }
  if (!items || items.length === 0)
    return res.status(400).json({ message: "Items required" });

  try {
    const result = await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findUnique({
        where: { id: invoiceId },
      });
      if (!invoice) throw new Error("Invoice not found");

      const totalRefund = items.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0,
      );
      const returnedByUserId = parseInt(req.user.id, 10);

      // Create return transaction
      const returnTx = await tx.returnTransaction.create({
        data: {
          invoice_id: invoice.id,
          returned_by: returnedByUserId,
          total_refund: totalRefund,
          items: {
            create: items.map((item) => ({
              product_id: item.product_id
                ? parseInt(item.product_id, 10)
                : null,
              product_name: item.product_name,
              quantity: item.quantity,
              price: item.price,
            })),
          },
        },
      });

      // Restock products
      for (const item of items) {
        if (item.product_id) {
          await tx.product.update({
            where: { id: parseInt(item.product_id, 10) },
            data: { stock: { increment: item.quantity } },
          });
        }
      }

      // Handle credit invoice adjustments
      if (invoice.is_credit && invoice.customer_id) {
        await tx.customer.update({
          where: { id: invoice.customer_id },
          data: { total_debt: { decrement: totalRefund } },
        });

        await tx.customerTransaction.create({
          data: {
            customer_id: invoice.customer_id,
            amount: totalRefund,
            type: "return_refund",
            reference_id: String(returnTx.id),
            note: "مرتجع بضاعة لفاتورة رقم #" + invoice.id,
            performed_by: returnedByUserId,
          },
        });
      }

      return returnTx;
    });

    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: err.message || "Server error" });
  }
});

module.exports = router;
