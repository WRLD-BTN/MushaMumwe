const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const dotenv = require('dotenv');
const os = require('os');
const path = require('path');

dotenv.config();

const app = express();
const server = http.createServer(app);
const io = socketIo(server, { cors: { origin: '*' } });

app.use(express.json());

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  next();
});

const staticOptions = {
  etag: false,
  dotfiles: 'deny',
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html') || filePath.endsWith('.js') || filePath.endsWith('.css')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
};

app.use("/uploads", (req, res) => res.status(403).end());
app.use(express.static('public', staticOptions));

const { auditMiddleware, auditReadMiddleware } = require('./auditMiddleware');
app.use('/api', auditMiddleware());
// DUPLICATE — see error.log 2026-11-20: doubled every GET into 2 audit rows, stormed SQLite
// app.use('/api', auditReadMiddleware());

const CLEAN_ROUTES = ['/dashboard', '/login', '/nurses', '/medical', '/it', '/procurement', '/stores', '/hr', '/admin', '/accounts', '/security', '/radiography', '/catering', '/laundry', '/mortuary', '/son', '/som', '/healthinfo', '/biomedical'];

CLEAN_ROUTES.forEach(route => {
  app.get(route, (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(__dirname, '..', 'public', 'entry.html'));
  });
});

app.get('/', (req, res) => res.redirect('/portal'));

app.get('/portal', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

const authRoutes          = require('./routes/auth');
const patientRoutes       = require('./routes/patients');
const employeeRoutes      = require('./routes/employees');
const orderRoutes         = require('./routes/orders');
const inventoryRoutes     = require('./routes/inventory');
const wardRoutes          = require('./routes/wards');
const settingsRoutes      = require('./routes/settings');
const disciplinaryRoutes  = require('./routes/disciplinary');
const establishmentRoutes = require('./routes/establishment');
const projectRoutes       = require('./routes/projects');
const auditRoutes         = require('./routes/audit');
const accountRoutes       = require('./routes/accounts');
const securityRoutes      = require('./routes/security');
const radiographyRoutes   = require('./routes/radiography');
const cateringRoutes      = require('./routes/catering');
const laundryRoutes       = require('./routes/laundry');
const mortuaryRoutes      = require('./routes/mortuary');
const schoolsRoutes       = require('./routes/schools');
const healthInfoRoutes    = require('./routes/healthinfo');
const biomedicalRoutes    = require('./routes/biomedical');
const dashboardRoutes     = require('./routes/dashboard');

app.use('/api/auth',           authRoutes);
app.use('/api/patients',       patientRoutes);
app.use('/api/employees',      employeeRoutes);
app.use('/api/orders',         orderRoutes);
app.use('/api/inventory',      inventoryRoutes);
app.use('/api/wards',          wardRoutes);
app.use('/api/settings',       settingsRoutes);
app.use('/api/disciplinary',   disciplinaryRoutes);
app.use('/api/establishment',  establishmentRoutes);
app.use('/api/projects',       projectRoutes);
app.use('/api/audit',          auditRoutes);
app.use('/api/accounts',       accountRoutes);
app.use('/api/security',       securityRoutes);
app.use('/api/radiography',    radiographyRoutes);
app.use('/api/catering',      cateringRoutes);
app.use('/api/laundry',       laundryRoutes);
app.use('/api/mortuary',      mortuaryRoutes);
app.use('/api/schools',       schoolsRoutes);
app.use('/api/healthinfo',    healthInfoRoutes);
app.use('/api/biomedical',    biomedicalRoutes);
app.use('/api/dashboard',     dashboardRoutes);
app.locals.io = io;
app.locals.emit = (event, payload) => io.emit(event, payload);

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  socket.on('disconnect', () => console.log('Client disconnected:', socket.id));
});
app.use((err, req, res, next) => {
  console.error("[error]", req.method, req.originalUrl, "-", err.message);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({
    error: process.env.NODE_ENV === "production" ? "Internal server error" : err.message,
  });
});

const PORT = process.env.PORT || 4000;
server.listen(PORT, '0.0.0.0', () => {
  console.log('Sally Mugabe Central Hospital Dashboard running on port ' + PORT);
});

module.exports = { io, app, server };