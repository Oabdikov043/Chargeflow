// CF-12: „what-if“ преглед на препланирането (не записва нищо в базата).
const pool = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const { loadSnapshot } = require('../services/planningService');
const { createPlannerRouter } = require('../planning/router');

module.exports = createPlannerRouter({
  authenticate,
  authorize,
  loadSnapshot: () => loadSnapshot(pool),
});
