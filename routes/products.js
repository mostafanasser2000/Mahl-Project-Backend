const express = require("express");
const { v4: uuidv4 } = require("uuid");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const prisma = require("../db");
const { authMiddleware, requirePermission, requireAnyPermission } = require("../middleware/auth");

const router = express.Router();

const UPLOADS_DIR = process.env.VERCEL
  ? path.join("/tmp", "uploads")
  : process.pkg
    ? path.join(path.dirname(process.execPath), "uploads")
    : path.join(__dirname, "../uploads");

try {
  if (!fs.existsSync(UPLOADS_DIR))
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
} catch (err) {
  console.warn("Could not create UPLOADS_DIR:", err.message);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) =>
    cb(null, `${uuidv4()}${path.extname(file.originalname)}`),
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// --- Categories ---
router.get("/categories", authMiddleware, requireAnyPermission(["inventory.view", "pos.view"]), async (req, res) => {
  res.json(await prisma.category.findMany({ orderBy: { name: "asc" } }));
});

router.post("/categories", authMiddleware, requirePermission("inventory.manage"), async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ message: "Name required" });
  res.json(await prisma.category.create({ data: { name: name.trim() } }));
});

router.put("/categories/:id", authMiddleware, requirePermission("inventory.manage"), async (req, res) => {
  const categoryId = parseInt(req.params.id, 10);
  if (isNaN(categoryId))
    return res.status(400).json({ message: "Invalid category ID" });
  const { name } = req.body;
  if (!name) return res.status(400).json({ message: "Name required" });
  res.json(
    await prisma.category.update({
      where: { id: categoryId },
      data: { name: name.trim() },
    }),
  );
});

// --- Image upload ---
router.post(
  "/upload-image",
  authMiddleware,
  requirePermission("inventory.manage"),
  upload.single("image"),
  (req, res) => {
    if (!req.file) return res.status(400).json({ message: "No file uploaded" });
    res.json({ url: `/uploads/${req.file.filename}` });
  },
);

router.delete("/image", authMiddleware, requirePermission("inventory.manage"), (req, res) => {
  const { imageUrl } = req.body;
  if (imageUrl) {
    const filePath = path.join(UPLOADS_DIR, path.basename(imageUrl));
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  res.json({ success: true });
});

// --- Products ---
router.get("/", authMiddleware, requireAnyPermission(["inventory.view", "pos.view"]), async (req, res) => {
  const products = await prisma.product.findMany({
    include: { category: true },
    orderBy: { name: "asc" },
  });
  res.json(products);
});

router.get("/:id", authMiddleware, requireAnyPermission(["inventory.view", "pos.view"]), async (req, res) => {
  const productId = parseInt(req.params.id, 10);
  if (isNaN(productId))
    return res.status(400).json({ message: "Invalid product ID" });
  const product = await prisma.product.findUnique({
    where: { id: productId },
    include: { category: true },
  });
  if (!product) return res.status(404).json({ message: "Product not found" });
  res.json(product);
});

router.post("/", authMiddleware, requirePermission("inventory.manage"), async (req, res) => {
  const {
    name,
    barcode,
    sku,
    buy_price,
    sell_price_cash,
    sell_price_credit,
    stock,
    category_id,
    image_url,
  } = req.body;
  if (!name) return res.status(400).json({ message: "Name required" });

  // Auto-generate Barcode starting from 1001 if not provided
  let finalBarcode = barcode?.trim() || sku?.trim() || null;
  if (!finalBarcode) {
    try {
      const existingProducts = await prisma.product.findMany({
        select: { barcode: true },
      });
      const numericBarcodes = existingProducts
        .map((p) => parseInt(p.barcode, 10))
        .filter((val) => !isNaN(val) && val >= 1000);
      const maxVal =
        numericBarcodes.length > 0 ? Math.max(...numericBarcodes) : 1000;
      finalBarcode = String(maxVal + 1);
    } catch (err) {
      console.error("Error generating automatic barcode:", err);
    }
  }

  const parsedCategoryId = category_id ? parseInt(category_id, 10) : null;

  const product = await prisma.product.create({
    data: {
      name: name.trim(),
      sku: finalBarcode,
      barcode: finalBarcode,
      buy_price: buy_price || 0,
      sell_price_cash: sell_price_cash || 0,
      sell_price_credit: sell_price_credit || 0,
      stock: stock || 0,
      category_id: !isNaN(parsedCategoryId) ? parsedCategoryId : null,
      image_url: image_url || null,
    },
    include: { category: true },
  });
  res.json(product);
});

router.put("/:id", authMiddleware, requirePermission("inventory.manage"), async (req, res) => {
  const productId = parseInt(req.params.id, 10);
  if (isNaN(productId))
    return res.status(400).json({ message: "Invalid product ID" });
  const d = req.body;
  try {
    const parsedCategoryId =
      d.category_id !== undefined
        ? d.category_id
          ? parseInt(d.category_id, 10)
          : null
        : undefined;
    const codeVal =
      d.barcode !== undefined
        ? d.barcode?.trim() || null
        : d.sku !== undefined
          ? d.sku?.trim() || null
          : undefined;
    const product = await prisma.product.update({
      where: { id: productId },
      data: {
        ...(d.name !== undefined ? { name: d.name.trim() } : {}),
        ...(codeVal !== undefined ? { barcode: codeVal, sku: codeVal } : {}),
        ...(d.buy_price !== undefined ? { buy_price: d.buy_price } : {}),
        ...(d.sell_price_cash !== undefined
          ? { sell_price_cash: d.sell_price_cash }
          : {}),
        ...(d.sell_price_credit !== undefined
          ? { sell_price_credit: d.sell_price_credit }
          : {}),
        ...(d.stock !== undefined ? { stock: d.stock } : {}),
        ...(parsedCategoryId !== undefined
          ? { category_id: !isNaN(parsedCategoryId) ? parsedCategoryId : null }
          : {}),
        ...(d.is_active !== undefined ? { is_active: d.is_active } : {}),
        ...(d.image_url !== undefined
          ? { image_url: d.image_url || null }
          : {}),
      },
      include: { category: true },
    });
    res.json(product);
  } catch (err) {
    if (err.code === "P2025")
      return res.status(404).json({ message: "Product not found" });
    throw err;
  }
});

module.exports = router;
