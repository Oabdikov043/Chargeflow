'use strict';
// Максимален поток (Dinic) с реални капацитети. Детерминиран: ребрата се обхождат в реда на добавяне.

const FLOW_EPS = 1e-9;

class FlowNetwork {
  constructor(nodes) {
    this.nodes = nodes;
    this.adj = Array.from({ length: nodes }, () => []);
    this.to = [];
    this.cap = [];
    this.level = new Array(nodes).fill(-1);
    this.iter = new Array(nodes).fill(0);
  }

  addEdge(u, v, capacity) {
    const id = this.to.length;
    this.to.push(v); this.cap.push(capacity); this.adj[u].push(id);
    this.to.push(u); this.cap.push(0); this.adj[v].push(id + 1);
    return id;
  }

  /** Поток през ребро. */
  flow(edgeId) {
    return this.cap[edgeId ^ 1];
  }

  /** Нов общ капацитет на ребро (включително вече пуснатия поток). */
  setCapacity(edgeId, capacity) {
    this.cap[edgeId] = Math.max(0, capacity - this.cap[edgeId ^ 1]);
  }

  bfs(s, t) {
    this.level.fill(-1);
    const queue = [s];
    this.level[s] = 0;
    for (let qi = 0; qi < queue.length; qi++) {
      const u = queue[qi];
      for (const e of this.adj[u]) {
        const v = this.to[e];
        if (this.cap[e] > FLOW_EPS && this.level[v] < 0) {
          this.level[v] = this.level[u] + 1;
          queue.push(v);
        }
      }
    }
    return this.level[t] >= 0;
  }

  dfs(u, t, pushed) {
    if (u === t) return pushed;
    for (; this.iter[u] < this.adj[u].length; this.iter[u]++) {
      const e = this.adj[u][this.iter[u]];
      const v = this.to[e];
      if (this.cap[e] > FLOW_EPS && this.level[v] === this.level[u] + 1) {
        const d = this.dfs(v, t, Math.min(pushed, this.cap[e]));
        if (d > FLOW_EPS) {
          this.cap[e] -= d;
          this.cap[e ^ 1] += d;
          return d;
        }
      }
    }
    return 0;
  }

  /** Продължава от текущия поток; връща добавеното количество. */
  maxFlow(s, t) {
    let total = 0;
    while (this.bfs(s, t)) {
      this.iter.fill(0);
      let f;
      while ((f = this.dfs(s, t, Infinity)) > FLOW_EPS) total += f;
    }
    return total;
  }
}

module.exports = { FlowNetwork };
