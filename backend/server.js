const os = require('os');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const env = require('./config/env');
const { initDatabase } = require('./db/database');
const authRoutes = require('./routes/auth');
const categoryRoutes = require('./routes/categories');
const taskRoutes = require('./routes/tasks');
const { errorHandler } = require('./middleware/errorHandler');

function getLanAddresses() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

async function startServer() {
  await initDatabase();

  const app = express();
  app.set('trust proxy', 1);

  // Security headers (configured to allow local PWA assets & inline SVG)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"],
          manifestSrc: ["'self'"],
          workerSrc: ["'self'"],
          upgradeInsecureRequests: null
        }
      },
      crossOriginEmbedderPolicy: false
    })
  );

  app.use(
    cors({
      origin: env.corsOrigin === '*' ? true : env.corsOrigin.split(',').map((s) => s.trim()),
      credentials: true
    })
  );

  app.use(express.json({ limit: '256kb' }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please wait a few minutes and try again.' }
  });

  // Health check
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', app: 'Do List', timestamp: new Date().toISOString() });
  });

  // API routes
  app.use('/api/auth', authLimiter, authRoutes);
  app.use('/api/categories', categoryRoutes);
  app.use('/api/tasks', taskRoutes);

  // Unknown API route handler
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Static frontend (PWA)
  const publicDir = path.resolve(__dirname, '../public');
  app.use(
    express.static(publicDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      }
    })
  );

  // SPA fallback
  app.get('*', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use(errorHandler);

  app.listen(env.port, env.host, () => {
    console.log('\n==============================================');
    console.log('  Do List Full-Stack App is running!');
    console.log('==============================================');
    console.log(`  Local PC:    http://localhost:${env.port}`);
    const lanIps = getLanAddresses();
    for (const ip of lanIps) {
      console.log(`  Phone Wi-Fi: http://${ip}:${env.port}`);
    }
    console.log(`  Database:    ${env.dbPath}`);
    console.log('==============================================\n');
  });
}

startServer().catch((err) => {
  console.error('Failed to start Do List server:', err);
  process.exit(1);
});
