const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const authRoutes = require('./routes/auth');
const usersRoutes = require('./routes/users');
const customersRoutes = require('./routes/customers');
const productsRoutes = require('./routes/products');
const invoicesRoutes = require('./routes/invoices');
const expensesRoutes = require('./routes/expenses');
const ordersRoutes = require('./routes/orders');
const dashboardRoutes = require('./routes/dashboard');
const reportsRoutes = require('./routes/reports');
const installmentConfigsRoutes = require('./routes/installment-configs');
const revenueRoutes = require('./routes/revenue');
const systemRoutes = require('./routes/system');

const app = express();

app.use(cors());
app.use(express.json());

// Serve uploaded product images
const uploadsDir = process.env.VERCEL
  ? path.join('/tmp', 'uploads')
  : path.join(__dirname, 'uploads');

try {
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
} catch (err) {
  console.warn('Could not create uploadsDir:', err.message);
}
app.use('/uploads', express.static(uploadsDir));

const frontendDistDir = path.join(__dirname, '..', 'frontend', 'dist');
const serveFrontend =
  process.env.SERVE_FRONTEND === 'true' && fs.existsSync(frontendDistDir);

// API Health Check Endpoints for Render monitoring
const healthEndpoints = serveFrontend
  ? ['/health', '/healthz', '/api/health']
  : ['/', '/health', '/healthz', '/api/health'];

app.get(healthEndpoints, (req, res) => {
  res.status(200).json({ status: 'healthy', service: 'LedgerBook API', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/customers', customersRoutes);
app.use('/api/products', productsRoutes);
app.use('/api/invoices', invoicesRoutes);
app.use('/api/expenses', expensesRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/installment-configs', installmentConfigsRoutes);
app.use('/api/revenue', revenueRoutes);
app.use('/api/system', systemRoutes);

if (serveFrontend) {
  app.use(express.static(frontendDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
      return next();
    }
    res.sendFile(path.join(frontendDistDir, 'index.html'));
  });
}

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Backend API server running on port ${PORT}`);
});

module.exports = app;
