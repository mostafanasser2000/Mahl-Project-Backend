const prisma = require('./db');
const { v4: uuidv4 } = require('uuid');

async function seed() {
  try {
    // Delete existing configs if any
    await prisma.installmentPlanConfig.deleteMany({});

    // Create defaults
    await prisma.installmentPlanConfig.createMany({
      data: [
        {
          id: uuidv4(),
          name: 'خطة تقسيط 3 أشهر',
          months: 3,
          min_amount: 500,
          max_amount: 1500,
        },
        {
          id: uuidv4(),
          name: 'خطة تقسيط 6 أشهر',
          months: 6,
          min_amount: 1501,
          max_amount: 3000,
        },
        {
          id: uuidv4(),
          name: 'خطة تقسيط 12 شهر',
          months: 12,
          min_amount: 3001,
          max_amount: 1000000,
        },
      ],
    });
    console.log('Seeded installment plan configurations successfully!');
  } catch (err) {
    console.error('Error seeding configurations:', err);
  } finally {
    await prisma.$disconnect();
  }
}

seed();
