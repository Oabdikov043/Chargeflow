'use strict';
// Модул „Планиране и оптимизация“ (CF-10/11/12).
// services/planningEngine.js изисква само { name, plan(snapshot) } – виж docs/PLANNER_CONTRACT.md.
const { plan, ENGINE_NAME } = require('./engine');
const { replan, applyChanges } = require('./replan');
const { validatePlanInvariants } = require('./validate');
const { toPreviousContext } = require('./warnings');
const { createPlannerRouter } = require('./router');

module.exports = {
  name: ENGINE_NAME,
  plan,
  replan,
  applyChanges,
  validatePlanInvariants,
  toPreviousContext,
  createPlannerRouter,
};
