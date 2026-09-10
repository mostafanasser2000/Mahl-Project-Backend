/**
 * Seed script: clears existing data and populates the DB with realistic Arabic fake data.
 * Run: node seed.js  (from the backend/ directory)
 * Preserves existing users — does NOT delete them.
 */

const { PrismaClient } = require('@prisma/client');
const { v4: uuidv4 } = require('uuid');

const prisma = new PrismaClient();

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

function randomBetween(a, b) {
  return Math.floor(Math.random() * (b - a + 1)) + a;
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

async function main() {
  console.log('Clearing existing data...');

  // Delete in dependency order
  await prisma.customerTransaction.deleteMany();
  await prisma.invoiceItem.deleteMany();
  await prisma.invoice.deleteMany();
  await prisma.purchaseInvoiceItem.deleteMany();
  await prisma.purchaseInvoice.deleteMany();
  await prisma.expense.deleteMany();
  await prisma.order.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.product.deleteMany();
  await prisma.category.deleteMany();

  console.log('Cleared. Seeding...');

  // ── Use the first admin user found ───────────────────────────────────────
  let adminUser = await prisma.user.findFirst({ where: { role: 'admin' } });
  if (!adminUser) {
    const bcrypt = require('bcryptjs');
    const hash = await bcrypt.hash('admin123', 10);
    adminUser = await prisma.user.create({
      data: {
        username: 'admin',
        full_name: 'مدير النظام',
        password_hash: hash,
        role: 'admin',
      },
    });
    console.log('Created default admin user (admin / admin123)');
  }

  // ── Categories ───────────────────────────────────────────────────────────
  // ── Categories ────────────────────────────────────────────────────────────
  const categoryNames = [
    'مواد غذائية',
    'مشروبات',
    'منظفات ومواد تنظيف',
    'مستلزمات مكتبية',
    'منتجات الألبان',
    'وجبات خفيفة',
  ];

  const categories = await Promise.all(
    categoryNames.map((name) =>
      prisma.category.create({ data: { name } })
    )
  );

  const [catFood, catDrinks, catClean, catOffice, catDairy, catSnacks] = categories;
  console.log('Categories created');

  // ── Products ─────────────────────────────────────────────────────────────
  const productData = [
    { name: 'أرز مصري 5 كجم',         buy: 45,  cash: 55,  credit: 60,  stock: 120, cat: catFood },
    { name: 'زيت نخيل 1.5 لتر',        buy: 28,  cash: 35,  credit: 38,  stock: 80,  cat: catFood },
    { name: 'سكر أبيض 1 كجم',          buy: 12,  cash: 16,  credit: 18,  stock: 200, cat: catFood },
    { name: 'معكرونة 500 جم',           buy: 8,   cash: 12,  credit: 14,  stock: 150, cat: catFood },
    { name: 'طحين أبيض 2 كجم',         buy: 18,  cash: 24,  credit: 26,  stock: 90,  cat: catFood },
    { name: 'عدس أحمر 1 كجم',          buy: 14,  cash: 20,  credit: 22,  stock: 70,  cat: catFood },
    { name: 'عصير برتقال 1 لتر',       buy: 10,  cash: 15,  credit: 17,  stock: 100, cat: catDrinks },
    { name: 'ماء معدني 1.5 لتر',       buy: 3,   cash: 5,   credit: 6,   stock: 300, cat: catDrinks },
    { name: 'مشروب غازي 330 مل',       buy: 5,   cash: 8,   credit: 9,   stock: 250, cat: catDrinks },
    { name: 'عصير مانجو 250 مل',       buy: 6,   cash: 9,   credit: 10,  stock: 180, cat: catDrinks },
    { name: 'شاي أحمر 100 كيس',        buy: 22,  cash: 30,  credit: 33,  stock: 60,  cat: catDrinks },
    { name: 'منظف أرضيات 750 مل',      buy: 15,  cash: 22,  credit: 25,  stock: 70,  cat: catClean },
    { name: 'صابون غسيل 1 كجم',        buy: 20,  cash: 28,  credit: 31,  stock: 50,  cat: catClean },
    { name: 'معقم يدين 500 مل',        buy: 25,  cash: 35,  credit: 38,  stock: 40,  cat: catClean },
    { name: 'سائل جلي الأطباق 750 مل', buy: 12,  cash: 18,  credit: 20,  stock: 90,  cat: catClean },
    { name: 'دفتر A4 200 ورقة',        buy: 12,  cash: 18,  credit: 20,  stock: 80,  cat: catOffice },
    { name: 'أقلام حبر جاف (علبة 10)', buy: 10,  cash: 15,  credit: 17,  stock: 60,  cat: catOffice },
    { name: 'مشابك ورق (علبة)',        buy: 5,   cash: 8,   credit: 9,   stock: 100, cat: catOffice },
    { name: 'أوراق لاصقة ملونة',       buy: 8,   cash: 13,  credit: 15,  stock: 55,  cat: catOffice },
    { name: 'حليب طازج 1 لتر',         buy: 14,  cash: 18,  credit: 20,  stock: 60,  cat: catDairy },
    { name: 'لبن زبادي 500 جم',        buy: 10,  cash: 14,  credit: 16,  stock: 45,  cat: catDairy },
    { name: 'جبنة بيضاء 500 جم',       buy: 30,  cash: 40,  credit: 44,  stock: 35,  cat: catDairy },
    { name: 'زبدة 200 جم',             buy: 18,  cash: 25,  credit: 27,  stock: 40,  cat: catDairy },
    { name: 'شيبس 80 جم',              buy: 5,   cash: 8,   credit: 9,   stock: 150, cat: catSnacks },
    { name: 'بسكويت شوكولاتة 150 جم',  buy: 8,   cash: 12,  credit: 14,  stock: 120, cat: catSnacks },
    { name: 'مكسرات مشكلة 200 جم',     buy: 22,  cash: 32,  credit: 35,  stock: 60,  cat: catSnacks },
  ];

  const products = await Promise.all(
    productData.map((p, idx) =>
      prisma.product.create({
        data: {
          name: p.name,
          sku: String(1001 + idx),
          buy_price: p.buy,
          sell_price_cash: p.cash,
          sell_price_credit: p.credit,
          stock: p.stock,
          category_id: p.cat?.id || null,
          is_active: true,
        },
      })
    )
  );

  console.log('Products created');

  // ── Customers ────────────────────────────────────────────────────────────
  const customerData = [
    { name: 'محمد أحمد الرشيدي',     phone: '0501234567' },
    { name: 'علي حسن المطيري',        phone: '0559876543' },
    { name: 'فاطمة محمود السالم',     phone: '0512345678' },
    { name: 'عبدالله خالد العتيبي',   phone: '0533344455' },
    { name: 'نورة سعد القحطاني',      phone: '0566778899' },
    { name: 'خالد يوسف الشمري',       phone: '0544332211' },
    { name: 'سارة ناصر الدوسري',      phone: '0577889900' },
    { name: 'عمر إبراهيم الغامدي',    phone: '0588776655' },
    { name: 'ريم عبدالرحمن العنزي',   phone: '0522334455' },
    { name: 'حسن مطلق الحربي',        phone: '0511223344' },
    { name: 'منى صالح الزهراني',      phone: '0599887766' },
    { name: 'بدر محمد الرويلي',       phone: '0555443322' },
  ];

  const customers = await Promise.all(
    customerData.map((c) =>
      prisma.customer.create({
        data: { name: c.name, phone: c.phone, total_debt: 0 },
      })
    )
  );

  console.log('Customers created');

  // ── Invoices (last 45 days) ───────────────────────────────────────────────
  for (let i = 0; i < 60; i++) {
    const isCredit = randomBetween(0, 3) === 0; // ~25% credit
    const customer = isCredit ? pickRandom(customers) : null;
    const numItems = randomBetween(1, 5);
    const selectedProducts = [];

    for (let j = 0; j < numItems; j++) {
      selectedProducts.push({
        product: pickRandom(products),
        quantity: randomBetween(1, 6),
      });
    }

    const totalAmount = selectedProducts.reduce((sum, item) => {
      const price = isCredit ? item.product.sell_price_credit : item.product.sell_price_cash;
      return sum + price * item.quantity;
    }, 0);

    const createdAt = daysAgo(randomBetween(0, 45));

    const invoice = await prisma.invoice.create({
      data: {
        user_id: adminUser.id,
        customer_id: customer?.id || null,
        customer_name: null,
        is_credit: isCredit,
        total_amount: totalAmount,
        created_at: createdAt,
        items: {
          create: selectedProducts.map((item) => ({
            product_id: item.product.id,
            quantity: item.quantity,
            price: isCredit ? item.product.sell_price_credit : item.product.sell_price_cash,
            cost: item.product.buy_price,
          })),
        },
      },
    });

    if (isCredit && customer) {
      await prisma.customer.update({
        where: { id: customer.id },
        data: { total_debt: { increment: totalAmount } },
      });
      await prisma.customerTransaction.create({
        data: {
          customer_id: customer.id,
          amount: totalAmount,
          type: 'purchase_on_credit',
          reference_id: String(invoice.id),
          note: `فاتورة رقم #${invoice.id}`,
          created_at: createdAt,
        },
      });
    }
  }

  console.log('Invoices created');

  // ── Partial payments from credit customers ────────────────────────────────
  const debtors = await prisma.customer.findMany({ where: { total_debt: { gt: 0 } } });
  for (const cust of debtors.slice(0, 5)) {
    const payment = Math.floor(cust.total_debt * randomBetween(20, 50) / 100);
    if (payment > 0) {
      await prisma.customerTransaction.create({
        data: {
          customer_id: cust.id,
          amount: payment,
          type: 'payment_installment',
          note: 'دفعة جزئية',
          performed_by: adminUser.id,
          created_at: daysAgo(randomBetween(1, 15)),
        },
      });
      await prisma.customer.update({
        where: { id: cust.id },
        data: { total_debt: { decrement: payment } },
      });
    }
  }

  console.log('Payments recorded');

  // ── Expenses ─────────────────────────────────────────────────────────────
  const expenseData = [
    { title: 'فاتورة كهرباء',       amount: 350,  type: 'other',    days: 2 },
    { title: 'إيجار المحل',         amount: 2000, type: 'other',    days: 10 },
    { title: 'صيانة ثلاجة العرض',   amount: 150,  type: 'other',    days: 18 },
    { title: 'مستلزمات نظافة',      amount: 80,   type: 'other',    days: 4 },
    { title: 'فاتورة إنترنت',       amount: 100,  type: 'other',    days: 7 },
    { title: 'رواتب الموظفين',      amount: 3500, type: 'other',    days: 12 },
    { title: 'فاتورة مياه',         amount: 60,   type: 'other',    days: 20 },
    { title: 'تجديد ترخيص',        amount: 500,  type: 'other',    days: 30 },
  ];

  for (const exp of expenseData) {
    await prisma.expense.create({
      data: {
        title: exp.title,
        amount: exp.amount,
        type: exp.type,
        user_id: adminUser.id,
        date: daysAgo(exp.days),
      },
    });
  }

  // Purchase invoice
  await prisma.expense.create({
    data: {
      title: 'شراء بضاعة من المورد',
      amount: products[0].buy_price * 20 + products[1].buy_price * 15,
      type: 'purchase',
      user_id: adminUser.id,
      date: daysAgo(6),
      purchase_invoice: {
        create: {
          supplier_name: 'مورد الجملة المركزي',
          items: {
            create: [
              { product_id: products[0].id, product_name: products[0].name, quantity: 20, unit_price: products[0].buy_price },
              { product_id: products[1].id, product_name: products[1].name, quantity: 15, unit_price: products[1].buy_price },
              { product_id: products[6].id, product_name: products[6].name, quantity: 30, unit_price: products[6].buy_price },
            ],
          },
        },
      },
    },
  });

  console.log('Expenses created');

  // ── Orders ────────────────────────────────────────────────────────────────
  const orderData = [
    { customer: 'محمد سالم',    request: 'مطلوب 10 كيس أرز مصري',         status: 'pending',     days: 1 },
    { customer: 'أم خالد',      request: 'زيت نخيل بالجملة كمية كبيرة',   status: 'in_progress', days: 3 },
    { customer: 'مدرسة النور',  request: 'مستلزمات مكتبية كاملة للفصل',   status: 'pending',     days: 5 },
    { customer: 'مطعم الأصيل', request: '50 صندوق مشروبات غازية',         status: 'completed',   days: 8 },
    { customer: 'علي الغانم',   request: 'مواد تنظيف لمجمع سكني',         status: 'pending',     days: 2 },
    { customer: 'شركة الفجر',  request: 'طلبية شهرية مواد غذائية',        status: 'in_progress', days: 4 },
  ];

  for (const ord of orderData) {
    await prisma.order.create({
      data: {
        customer_name: ord.customer,
        request: ord.request,
        status: ord.status,
        user_id: adminUser.id,
        created_at: daysAgo(ord.days),
      },
    });
  }

  console.log('Orders created');
  console.log('\nSeed complete!');
  console.log(`  Data seeded for admin: ${adminUser.username}`);
  console.log(`  ${products.length} products, ${customers.length} customers, 60 invoices, ${expenseData.length + 1} expenses, ${orderData.length} orders`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
