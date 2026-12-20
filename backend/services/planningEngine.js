// CF-09: МЯСТОТО ЗА ВКЛЮЧВАНЕ НА АЛГОРИТЪМА НА МАНОЛ.
//
// Модулът на Studentа по оптимизация трябва само да експортира:
//     module.exports = { name: 'manol-v1', plan(snapshot) { ... return PlanResult } }
// Договорът (snapshot/PlanResult) е описан в docs/PLANNER_CONTRACT.md.
//
// Ред на избор на engine:
//   1) env PLANNER_MODULE=./planning/manolPlanner.js  (път спрямо папка backend/)
//   2) backend/planning/index.js, ако съществува (папката е на Манол – тук не се пипа)
//   3) services/baselinePlanner.js – временен EDF engine
// Тестовете могат да подменят engine-а чрез setPlanningEngine().

const path = require('path');
const baseline = require('./baselinePlanner');

let override = null;
let cached = null;

function isValidEngine(engine) {
  return engine && typeof engine.plan === 'function';
}

function loadEngine() {
  if (process.env.PLANNER_MODULE) {
    const engine = require(path.resolve(__dirname, '..', process.env.PLANNER_MODULE));
    if (!isValidEngine(engine)) throw new Error(`PLANNER_MODULE ${process.env.PLANNER_MODULE} не експортира plan(snapshot).`);
    return engine;
  }
  const planningDir = path.resolve(__dirname, '..', 'planning');
  try {
    const engine = require(planningDir);
    if (isValidEngine(engine)) return engine;
    console.warn('backend/planning не експортира plan(snapshot); използва се baseline planner.');
  } catch (err) {
    // Липсва само самият модул → fallback; грешка вътре в кода на Манол → показваме я
    if (err.code !== 'MODULE_NOT_FOUND' || !String(err.message).startsWith(`Cannot find module '${planningDir}'`)) throw err;
  }
  return baseline;
}

function getPlanningEngine() {
  if (override) return override;
  if (!cached) cached = loadEngine();
  return cached;
}

function setPlanningEngine(engine) {
  if (engine !== null && !isValidEngine(engine)) throw new TypeError('Engine трябва да има plan(snapshot).');
  override = engine;
}

module.exports = { getPlanningEngine, setPlanningEngine };
