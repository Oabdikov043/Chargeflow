const jwt = require('jsonwebtoken');
const pool = require('../config/db');

// Проверява дали има валиден JWT токен
async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Липсва токен за достъп.' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const result = await pool.query(
      'SELECT id, email, role FROM users WHERE id=$1', [decoded.id]
    );
    if (!result.rows.length) {
      return res.status(401).json({ error: 'Потребителят не съществува.' });
    }
    req.user = result.rows[0]; // role is always refreshed from DB
    next();
  } catch (err) {
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Невалиден или изтекъл токен.' });
    }
    next(err);
  }
}

// Проверява дали ролята на потребителя има достъп до маршрута
function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Не сте влезли в системата.' });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Нямате права за тази операция.',
      });
    }

    next();
  };
}

module.exports = { authenticate, authorize };
