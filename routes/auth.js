const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const prisma = require("../db");
const { authMiddleware, JWT_SECRET } = require("../middleware/auth");

const router = express.Router();

router.post("/login", async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ message: "Username and password required" });

  try {
    const user = await prisma.user.findUnique({ where: { username } });
    if (!user)
      return res
        .status(401)
        .json({ message: "اسم المستخدم أو كلمة المرور غير صحيحة" });

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid)
      return res
        .status(401)
        .json({ message: "اسم المستخدم أو كلمة المرور غير صحيحة" });

    let permissions = [];
    if (user.permissions) {
      try {
        permissions = typeof user.permissions === "string" ? JSON.parse(user.permissions) : user.permissions;
      } catch {
        permissions = [];
      }
    }

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role, permissions },
      JWT_SECRET,
      { expiresIn: "30d" },
    );

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.full_name || user.username,
        role: user.role,
        permissions,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/me", authMiddleware, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: parseInt(req.user.id, 10) },
  });
  if (!user) return res.status(404).json({ message: "User not found" });

  let permissions = [];
  if (user.permissions) {
    try {
      permissions = typeof user.permissions === "string" ? JSON.parse(user.permissions) : user.permissions;
    } catch {
      permissions = [];
    }
  }

  res.json({
    id: user.id,
    username: user.username,
    fullName: user.full_name || user.username,
    role: user.role,
    permissions,
  });
});

router.post("/setup", async (req, res) => {
  const { username, password, fullName } = req.body;
  if (!username || !password)
    return res.status(400).json({ message: "Username and password required" });

  try {
    const adminExists = await prisma.user.findFirst({
      where: { role: "admin" },
    });
    if (adminExists)
      return res.status(400).json({ message: "Admin already exists" });

    const passwordHash = await bcrypt.hash(password, 10);
    await prisma.user.create({
      data: {
        username: username.trim(),
        full_name: fullName?.trim() || username.trim(),
        password_hash: passwordHash,
        role: "admin",
      },
    });

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    if (err.code === "P2002")
      return res.status(400).json({ message: "اسم المستخدم موجود بالفعل" });
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/check-setup", async (req, res) => {
  try {
    const adminExists = await prisma.user.findFirst({
      where: { role: "admin" },
    });
    res.json({ adminExists: !!adminExists });
  } catch (err) {
    console.error("Error in /check-setup:", err);
    res
      .status(500)
      .json({ message: "Database connection error", adminExists: false });
  }
});

module.exports = router;
