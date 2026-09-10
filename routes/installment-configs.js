const express = require('express');
const { v4: uuidv4 } = require('uuid');
const prisma = require('../db');
const { authMiddleware, adminMiddleware } = require('../middleware/auth');

const router = express.Router();

// Get all configurations
router.get('/', authMiddleware, async (req, res) => {
  try {
    const configs = await prisma.installmentPlanConfig.findMany({
      orderBy: { months: 'asc' },
    });
    res.json(configs);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Create config
router.post('/', authMiddleware, adminMiddleware, async (req, res) => {
  const { name, months, min_amount, max_amount } = req.body;
  if (!name || months === undefined || min_amount === undefined || max_amount === undefined) {
    return res.status(400).json({ message: 'All fields are required' });
  }

  try {
    const config = await prisma.installmentPlanConfig.create({
      data: {
        id: uuidv4(),
        name,
        months: parseInt(months, 10),
        min_amount: parseFloat(min_amount),
        max_amount: parseFloat(max_amount),
      },
    });
    res.json(config);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Update config
router.put('/:id', authMiddleware, adminMiddleware, async (req, res) => {
  const configId = parseInt(req.params.id, 10);
  if (isNaN(configId)) return res.status(400).json({ message: 'Invalid config ID' });
  const { name, months, min_amount, max_amount } = req.body;
  try {
    const config = await prisma.installmentPlanConfig.update({
      where: { id: req.params.id },
      where: { id: configId },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(months !== undefined ? { months: parseInt(months, 10) } : {}),
        ...(min_amount !== undefined ? { min_amount: parseFloat(min_amount) } : {}),
        ...(max_amount !== undefined ? { max_amount: parseFloat(max_amount) } : {}),
      },
    });
    res.json(config);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Delete config
router.delete('/:id', authMiddleware, adminMiddleware, async (req, res) => {
  const configId = parseInt(req.params.id, 10);
  if (isNaN(configId)) return res.status(400).json({ message: 'Invalid config ID' });
  try {
    await prisma.installmentPlanConfig.delete({
      where: { id: req.params.id },
      where: { id: configId },
    });
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
