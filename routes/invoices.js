const express = require('express');
const { v4: uuidv4 } = require('uuid');
const prisma = require('../db');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

router.get('/', authMiddleware, async (req, res) => {
  const { start, end } = req.query;

  const now = new Date();
  const startDate = start ? new Date(start) : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const endDate = end ? new Date(end) : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  const invoices = await prisma.invoice.findMany({
    where: { created_at: { gte: startDate, lte: endDate } },
    include: {
      customer: { select: { name: true } },
      items: { include: { product: { select: { name: true, barcode: true } } } },
      returns: { include: { items: true } },
    },
    orderBy: { created_at: 'desc' },
  });

  res.json(invoices.map((inv) => ({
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
    returns: inv.returns,
    invoice_items: inv.items.map((item) => ({
      id: item.id,
      quantity: item.quantity,
      price: item.price,
      cost: item.cost,
      product_id: item.product_id,
      product: item.product,
    })),
  })));
});

router.post('/', authMiddleware, async (req, res) => {
  const { items, isCredit, customerId, customerName, userId, downPayment, paymentStatus } = req.body;
  if (!items || items.length === 0) return res.status(400).json({ message: 'Items required' });

  const finalDownPayment = parseFloat(downPayment || 0);
  const finalPaymentStatus = paymentStatus || "paid";

  const totalAmount = items.reduce((sum, item) => {
    const price = isCredit ? item.product.sell_price_credit : item.product.sell_price_cash;
    return sum + price * item.quantity;
  }, 0);

  const invoiceId = uuidv4();

  const invoice = await prisma.$transaction(async (tx) => {
    const created = await tx.invoice.create({
      data: {
        id: invoiceId,
        user_id: userId,
        customer_id: isCredit ? (customerId || null) : null,
        customer_name: customerName || null,
        is_credit: isCredit,
        down_payment: finalDownPayment,
        payment_status: finalPaymentStatus,
        total_amount: totalAmount,
        items: {
          create: items.map((item) => ({
            id: uuidv4(),
            product_id: item.product.id,
            quantity: item.quantity,
            price: isCredit ? item.product.sell_price_credit : item.product.sell_price_cash,
            cost: item.product.buy_price,
          })),
        },
      },
    });

    // Update stock for each product
    for (const item of items) {
      await tx.product.update({
        where: { id: item.product.id },
        data: { stock: { decrement: item.quantity } },
      });
    }

    // Credit sale: update customer debt and create transaction
    if (isCredit && customerId) {
      const netDebt = totalAmount - finalDownPayment;
      await tx.customer.update({
        where: { id: customerId },
        data: { total_debt: { increment: netDebt } },
      });

      // Log the credit purchase
      await tx.customerTransaction.create({
        data: {
          id: uuidv4(),
          customer_id: customerId,
          amount: totalAmount,
          type: 'purchase_on_credit',
          reference_id: invoiceId,
          note: `${invoiceId.slice(0, 8)}`,
          performed_by: userId,
        },
      });

      // Log the down payment if exists
      if (finalDownPayment > 0) {
        await tx.customerTransaction.create({
          data: {
            id: uuidv4(),
            customer_id: customerId,
            amount: finalDownPayment,
            type: 'payment_installment',
            reference_id: invoiceId,
            note: `دفعة مقدم لفاتورة رقم ${invoiceId.slice(0, 8)}`,
            performed_by: userId,
          },
        });
      }
    }

    return created;
  });

  res.json(invoice);
});

// Confirm delayed cash payment
router.put('/:id/confirm-payment', authMiddleware, async (req, res) => {
  try {
    const updated = await prisma.invoice.update({
      where: { id: req.params.id },
      data: { payment_status: 'paid' },
    });
    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get single invoice details
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const invoice = await prisma.invoice.findUnique({
      where: { id: req.params.id },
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
    if (!invoice) return res.status(404).json({ message: 'Invoice not found' });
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
    res.status(500).json({ message: 'Server error' });
  }
});

// Process Returns
router.post('/:id/returns', authMiddleware, async (req, res) => {
  const { items } = req.body; // Array of { product_id, product_name, quantity, price }
  if (!items || items.length === 0) return res.status(400).json({ message: 'Items required' });

  try {
    const result = await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findUnique({
        where: { id: req.params.id },
      });
      if (!invoice) throw new Error('Invoice not found');

      const totalRefund = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const returnId = uuidv4();

      // Create return transaction
      const returnTx = await tx.returnTransaction.create({
        data: {
          id: returnId,
          invoice_id: invoice.id,
          returned_by: req.user.id,
          total_refund: totalRefund,
          items: {
            create: items.map((item) => ({
              id: uuidv4(),
              product_id: item.product_id || null,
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
            where: { id: item.product_id },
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
            id: uuidv4(),
            customer_id: invoice.customer_id,
            amount: totalRefund,
            type: 'return_refund',
            reference_id: returnId,
            note: `مرتجع بضاعة لفاتورة رقم ${invoice.id.slice(0, 8)}`,
            performed_by: req.user.id,
          },
        });
      }

      return returnTx;
    });

    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: err.message || 'Server error' });
  }
});

module.exports = router;
