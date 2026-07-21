const express = require('express');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const prisma = require('../db');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

const UPLOADS_DIR = process.env.VERCEL
  ? path.join('/tmp', 'uploads')
  : (process.pkg
    ? path.join(path.dirname(process.execPath), 'uploads')
    : path.join(__dirname, '../uploads'));

try {
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
} catch (err) {
  console.warn('Could not create UPLOADS_DIR:', err.message);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname)}`),
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// --- Categories ---
router.get('/categories', authMiddleware, async (req, res) => {
  res.json(await prisma.category.findMany({ orderBy: { name: 'asc' } }));
});

router.post('/categories', authMiddleware, async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ message: 'Name required' });
  res.json(await prisma.category.create({ data: { id: uuidv4(), name: name.trim() } }));
});

router.put('/categories/:id', authMiddleware, async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ message: 'Name required' });
  res.json(await prisma.category.update({ where: { id: req.params.id }, data: { name: name.trim() } }));
});

// --- Image upload ---
router.post('/upload-image', authMiddleware, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
  res.json({ url: `/uploads/${req.file.filename}` });
});

router.delete('/image', authMiddleware, (req, res) => {
  const { imageUrl } = req.body;
  if (imageUrl) {
    const filePath = path.join(UPLOADS_DIR, path.basename(imageUrl));
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  res.json({ success: true });
});

// --- Products ---
router.get('/', authMiddleware, async (req, res) => {
  const products = await prisma.product.findMany({
    include: { category: true },
    orderBy: { name: 'asc' },
  });
  res.json(products);
});

router.get('/:id', authMiddleware, async (req, res) => {
  const product = await prisma.product.findUnique({
    where: { id: req.params.id },
    include: { category: true },
  });
  if (!product) return res.status(404).json({ message: 'Product not found' });
  res.json(product);
});

router.post('/', authMiddleware, async (req, res) => {
  const { name, barcode, buy_price, sell_price_cash, sell_price_credit, stock, category_id, image_url } = req.body;
  if (!name) return res.status(400).json({ message: 'Name required' });

  let finalBarcode = barcode?.trim() || null;
  if (!finalBarcode) {
    try {
      // Find the highest numeric barcode/code starting from 1000
      const existingProducts = await prisma.product.findMany({
        select: { barcode: true }
      });
      const numericBarcodes = existingProducts
        .map(p => parseInt(p.barcode, 10))
        .filter(val => !isNaN(val) && val >= 1000);
      const maxVal = numericBarcodes.length > 0 ? Math.max(...numericBarcodes) : 1000;
      finalBarcode = String(maxVal + 1);
    } catch (err) {
      console.error('Error generating automatic barcode:', err);
    }
  }

  const product = await prisma.product.create({
    data: {
      id: uuidv4(),
      name: name.trim(),
      barcode: finalBarcode,
      buy_price: buy_price || 0,
      sell_price_cash: sell_price_cash || 0,
      sell_price_credit: sell_price_credit || 0,
      stock: stock || 0,
      category_id: category_id || null,
      image_url: image_url || null,
    },
    include: { category: true },
  });
  res.json(product);
});

router.put('/:id', authMiddleware, async (req, res) => {
  const d = req.body;
  try {
    const product = await prisma.product.update({
      where: { id: req.params.id },
      data: {
        ...(d.name !== undefined ? { name: d.name.trim() } : {}),
        ...(d.barcode !== undefined ? { barcode: d.barcode?.trim() || null } : {}),
        ...(d.buy_price !== undefined ? { buy_price: d.buy_price } : {}),
        ...(d.sell_price_cash !== undefined ? { sell_price_cash: d.sell_price_cash } : {}),
        ...(d.sell_price_credit !== undefined ? { sell_price_credit: d.sell_price_credit } : {}),
        ...(d.stock !== undefined ? { stock: d.stock } : {}),
        ...(d.category_id !== undefined ? { category_id: d.category_id || null } : {}),
        ...(d.is_active !== undefined ? { is_active: d.is_active } : {}),
        ...(d.image_url !== undefined ? { image_url: d.image_url || null } : {}),
      },
      include: { category: true },
    });
    res.json(product);
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ message: 'Product not found' });
    throw err;
  }
});

module.exports = router;
