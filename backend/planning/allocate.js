'use strict';
// Ядро на разпределението: максимален поток за допустимост + 
// избор на пълно изпълнените заявки + детерминистично оформяне на плана.
const { FlowNetwork } = require('./flow');
const { EPS, floorKw } = require('./util');

const FEAS_TOL = 1e-6;
const pkey = (pointId, t) => `${pointId}|${t}`;

// Мрежа в kWh: източник → заявка → [точка-интервал] → интервал → сметище.
function buildNetwork(model, enabled, sinkOpen = true) {
  const n = model.reqs.length;
  const S = 0;
  const T = 1;
  const reqNode = (i) => 2 + i;
  const slotNode = (t) => 2 + n + t;
  let nextNode = 2 + n + model.T;

  // точка+интервал, делени от повече от една активна заявка → отделен възел с лимита на точката
  const members = new Map();
  model.reqs.forEach((r, i) => {
    if (!r.active) return;
    for (const u of r.uses) {
      const key = pkey(r.pointId, u.t);
      const list = members.get(key);
      if (list) list.push(i); else members.set(key, [i]);
    }
  });
  const psNode = new Map();
  for (const [key, list] of members) if (list.length > 1) psNode.set(key, nextNode++);

  const net = new FlowNetwork(nextNode);
  const srcEdge = new Array(n).fill(-1);
  const useEdge = model.reqs.map(() => []);

  model.reqs.forEach((r, i) => {
    if (!r.active) return;
    srcEdge[i] = net.addEdge(S, reqNode(i), enabled[i] ? r.remaining : 0);
    for (const u of r.uses) {
      const target = psNode.get(pkey(r.pointId, u.t)) ?? slotNode(u.t);
      useEdge[i].push(net.addEdge(reqNode(i), target, r.capKw * u.hours));
    }
  });
  for (const [key, node] of psNode) {
    const [pointId, t] = key.split('|').map(Number);
    let h = 0;
    for (const i of members.get(key)) h = Math.max(h, model.reqs[i].uses.find((u) => u.t === t).hours);
    net.addEdge(node, slotNode(t), model.points.get(pointId).limitKw * h);
  }
  const sinkEdge = new Array(model.T).fill(-1);
  const sinkCap = new Array(model.T).fill(0);
  for (let t = 0; t < model.T; t++) {
    if (model.hmax[t] > 0) {
      sinkCap[t] = model.siteKw * model.hmax[t];
      sinkEdge[t] = net.addEdge(slotNode(t), T, sinkOpen ? sinkCap[t] : 0);
    }
  }
  return { net, S, T, srcEdge, useEdge, sinkEdge, sinkCap };
}

// Може ли всички заявки от множеството да се заредят ПЪЛНО до крайния си срок?
function isFeasibleSet(model, set) {
  let need = 0;
  const enabled = model.reqs.map((_, i) => set.has(i));
  for (const i of set) {
    const r = model.reqs[i];
    if (!r.active || r.capKw * r.totalHours < r.remaining - FEAS_TOL) return false;
    need += r.remaining;
  }
  if (need <= EPS) return true;
  const b = buildNetwork(model, enabled);
  return b.net.maxFlow(b.S, b.T) >= need - FEAS_TOL;
}

// Жаден избор: заявка се добавя само ако множеството остава допустимо (точна проверка с поток).
function selectCompleted(model, order) {
  const chosen = new Set();
  for (const i of order) {
    const r = model.reqs[i];
    if (!r.active) continue;
    if (r.capKw * r.totalHours < r.remaining - FEAS_TOL) continue; // сама точката не стига
    chosen.add(i);
    if (!isFeasibleSet(model, chosen)) chosen.delete(i);
  }
  return chosen;
}

/*
  Поток, в който изпълнените заявки са напълно наситени, а останалите ползват остатъка.
  Интервалите се „отварят“ във времеви ред – допълващите пътища не намаляват потока през
  сметището, затова ранните интервали се запълват максимално (приоритет 3).
  Връща мощности P[i][k] (kW) за заявка i и нейното k-то използваемо интервално.
*/
function solvePower(model, chosen) {
  const enabled = model.reqs.map((_, i) => chosen.has(i));
  const b = buildNetwork(model, enabled, false);
  for (let t = 0; t < model.T; t++) {
    if (b.sinkEdge[t] < 0) continue;
    b.net.setCapacity(b.sinkEdge[t], b.sinkCap[t]);
    b.net.maxFlow(b.S, b.T);
  }
  const held = b.sinkEdge.map((e) => (e < 0 ? 0 : b.net.flow(e)));
  b.sinkEdge.forEach((e, t) => { if (e >= 0) b.net.setCapacity(e, held[t]); });
  model.reqs.forEach((r, i) => {
    if (r.active && !enabled[i]) b.net.setCapacity(b.srcEdge[i], r.remaining);
  });
  for (let t = 0; t < model.T; t++) {
    if (b.sinkEdge[t] < 0) continue;
    b.net.setCapacity(b.sinkEdge[t], b.sinkCap[t]);
    b.net.maxFlow(b.S, b.T);
  }
  return model.reqs.map((r, i) => r.uses.map((u, k) => {
    const e = b.useEdge[i][k] === undefined ? 0 : b.net.flow(b.useEdge[i][k]);
    return e / u.hours;
  }));
}

//оформяне на плана

function computeUsage(model, P) {
  const site = new Array(model.T).fill(0);
  const point = new Map();
  model.reqs.forEach((r, i) => r.uses.forEach((u, k) => {
    const p = P[i][k];
    if (p <= 0) return;
    site[u.t] += p;
    point.set(pkey(r.pointId, u.t), (point.get(pkey(r.pointId, u.t)) ?? 0) + p);
  }));
  return { site, point };
}

/**
 * Потокът работи в енергия; частичните гранични интервали могат да дадат повече kW от лимита.
 * Тук мощностите се свеждат до допустими (засяга само рядките гранични случаи).
 */
function repairPower(model, P) {
  const bySlot = Array.from({ length: model.T }, () => []);
  model.reqs.forEach((r, i) => r.uses.forEach((u, k) => { if (P[i][k] > 0) bySlot[u.t].push([i, k]); }));

  for (let t = 0; t < model.T; t++) {
    const list = bySlot[t];
    if (!list.length) continue;
    const groups = new Map();
    for (const m of list) {
      const pid = model.reqs[m[0]].pointId;
      if (!groups.has(pid)) groups.set(pid, []);
      groups.get(pid).push(m);
    }
    for (const [pid, g] of groups) {
      const L = model.points.get(pid).limitKw;
      const sum = g.reduce((s, [i, k]) => s + P[i][k], 0);
      if (sum > L + 1e-9) for (const [i, k] of g) P[i][k] *= L / sum;
    }
    const sum = list.reduce((s, [i, k]) => s + P[i][k], 0);
    if (sum > model.siteKw + 1e-9) {
      const isBoundary = ([i, k]) => model.reqs[i].uses[k].hours < model.hmax[t] - 1e-12;
      const boundary = list.filter(isBoundary);
      const rest = list.filter((m) => !isBoundary(m));
      const restSum = rest.reduce((s, [i, k]) => s + P[i][k], 0);
      const bSum = boundary.reduce((s, [i, k]) => s + P[i][k], 0);
      const excess = sum - model.siteKw;
      if (bSum >= excess) {
        const f = (bSum - excess) / bSum;
        for (const [i, k] of boundary) P[i][k] *= f;
      } else {
        for (const [i, k] of boundary) P[i][k] = 0;
        const f = restSum > 0 ? model.siteKw / restSum : 0;
        for (const [i, k] of rest) P[i][k] *= f;
      }
    }
  }
}

/**
 * Front-loading: енергията на всяка заявка се мести към по-ранни интервали, докато има
 * свободен капацитет. Не променя доставеното и пази всички ограничения.
 */
function compactEarly(model, P) {
  const usage = computeUsage(model, P);
  for (let t = 0; t < model.T; t++) {
    model.reqs.forEach((r, i) => {
      const k1 = r.uses.findIndex((u) => u.t === t);
      if (k1 < 0) return;
      const h1 = r.uses[k1].hours;
      const L = r.point ? r.point.limitKw : 0;
      for (;;) {
        const roomCap = (r.capKw - P[i][k1]) * h1;
        const roomSite = (model.siteKw - usage.site[t]) * h1;
        const roomPoint = (L - (usage.point.get(pkey(r.pointId, t)) ?? 0)) * h1;
        const want = Math.min(roomCap, roomSite, roomPoint);
        if (want <= 1e-9) break;
        let k2 = -1;
        for (let k = r.uses.length - 1; k > k1; k--) if (P[i][k] > 1e-12) { k2 = k; break; }
        if (k2 < 0) break;
        const u2 = r.uses[k2];
        const de = Math.min(want, P[i][k2] * u2.hours);
        const dp1 = de / h1;
        const dp2 = de / u2.hours;
        P[i][k1] += dp1;
        P[i][k2] = Math.max(0, P[i][k2] - dp2);
        usage.site[t] += dp1; usage.site[u2.t] -= dp2;
        usage.point.set(pkey(r.pointId, t), (usage.point.get(pkey(r.pointId, t)) ?? 0) + dp1);
        usage.point.set(pkey(r.pointId, u2.t), (usage.point.get(pkey(r.pointId, u2.t)) ?? 0) - dp2);
      }
    });
  }
}

/** Минимална допустима мощност: p = 0 или p >= min. Вдига до min, ако има място, иначе нулира. */
function enforceMinPower(model, P) {
  const usage = computeUsage(model, P);
  const delivered = model.reqs.map((r, i) => r.uses.reduce((s, u, k) => s + P[i][k] * u.hours, 0));
  let dropped = 0;
  for (let t = 0; t < model.T; t++) {
    model.reqs.forEach((r, i) => {
      const k = r.uses.findIndex((u) => u.t === t);
      if (k < 0 || !r.point) return;
      const p = P[i][k];
      const min = r.point.minKw;
      if (p <= 1e-12 || min <= 0 || p >= min - 1e-9) return;
      const h = r.uses[k].hours;
      const canRaise = min <= r.capKw + 1e-9
        && usage.site[t] - p + min <= model.siteKw + 1e-9
        && (usage.point.get(pkey(r.pointId, t)) ?? 0) - p + min <= r.point.limitKw + 1e-9
        && delivered[i] - p * h + min * h <= r.remaining + 1e-9;
      const np = canRaise ? min : 0;
      usage.site[t] += np - p;
      usage.point.set(pkey(r.pointId, t), (usage.point.get(pkey(r.pointId, t)) ?? 0) + np - p);
      delivered[i] += (np - p) * h;
      P[i][k] = np;
      if (!canRaise) dropped++;
    });
  }
  return dropped;
}

/** Закръгляне надолу до 0,1 W – лимитите не се надвишават от закръгляне. */
function floorAll(P) {
  for (const row of P) for (let k = 0; k < row.length; k++) row[k] = floorKw(row[k]);
}

module.exports = { isFeasibleSet, selectCompleted, solvePower, repairPower, compactEarly, enforceMinPower, floorAll };
