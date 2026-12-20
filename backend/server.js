require('dotenv').config();
const express = require('express');
const cors = require('cors');

const authRoutes = require('./routes/auth');
const usersRoutes = require('./routes/users');
const siteRoutes = require('./routes/site');
const chargePointsRoutes = require('./routes/chargePoints');
const powerRoutes = require('./routes/power');
// Модул „Заявки и сесии“ (Виктор – CF-07/08/09/17/18)
const requestsRoutes = require('./routes/requests');
const sessionsRoutes = require('./routes/sessions');
const plansRoutes = require('./routes/plans');
const alertsRoutes = require('./routes/alerts');
const reportsRoutes = require('./routes/reports');
const eventsRoutes = require('./routes/events');

const app = express();

app.use(
  cors({
    origin: (process.env.FRONTEND_URL || 'http://localhost:5173').split(',').map(x => x.trim()),
    allowedHeaders: ['Content-Type', 'Authorization'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })
);
app.use(express.json());

// Бърза проверка дали сървърът работи
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/site', siteRoutes);
app.use('/api/charge-points', chargePointsRoutes);
app.use('/api/power', powerRoutes);
app.use('/api/requests', requestsRoutes);
app.use('/api/sessions', sessionsRoutes);
app.use('/api/plans', plansRoutes);
app.use('/api/alerts', alertsRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/events', eventsRoutes);

// 404 за несъществуващи маршрути
app.use((req, res) => {
  res.status(404).json({ error: 'Маршрутът не е намерен.', message: 'Маршрутът не е намерен.' });
});

// Глобален error handler
app.use((err, req, res, next) => {
  console.error(err);

  // Грешка от PostgreSQL при невалидно ID (напр. /api/charge-points/abc)
  if (err.code === '22P02') {
    return res.status(400).json({ error: 'Невалиден формат на входните данни или ID.' });
  }

  res.status(500).json({ error: 'Вътрешна грешка на сървъра.', message: 'Вътрешна грешка на сървъра.' });
});

if (require.main === module) {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be set to a random secret of at least 32 characters.');
  }
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => {
    console.log(`Сървърът работи на http://localhost:${PORT}`);
  });
}

module.exports = app;
