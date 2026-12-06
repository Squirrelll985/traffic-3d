// 微观交通流仿真引擎。该模块不依赖 Three.js，可在浏览器和 Node.js 中直接运行。

import { clamp, mulberry32, samplePolyline } from './math.js';
import { idmAcceleration, laneChangeSafe } from './idm.js';

export const VEHICLE_TYPES = {
  car: { length: 4.5, width: 1.85, height: 1.45, aMax: 1.75, b: 2.6, v0: 24, mass: 1 },
  truck: { length: 8.8, width: 2.35, height: 2.9, aMax: 1.05, b: 1.9, v0: 19, mass: 3.2 },
};

export const DEFAULT_DEMAND = {
  nb: 3400,
  sb: 3000,
  ewE: 1800,
  ewW: 1800,
  wn: 1100,
  ne: 550,
};

export const DEFAULT_PARAMS = {
  headway: 1.15,
  minGap: 1.8,
  aMax: 1.75,
  b: 2.6,
  delta: 4,
  politeness: 0.22,
  laneChangeThreshold: 0.18,
  mergeGapAhead: 16,
  mergeGapBehind: 12,
};

const ROUTE_INFO = {
  NB: { key: 'NB_THROUGH', spawnLane: 'nb' },
  SB: { key: 'SB_THROUGH', spawnLane: 'sb' },
  EW_E: { key: 'EW_EAST', spawnLane: 'ew-e' },
  EW_W: { key: 'EW_WEST', spawnLane: 'ew-w' },
  WN: { key: 'WEST_TO_NORTH', spawnLane: 'ramp-wn' },
  NE: { key: 'NORTH_TO_EAST', spawnLane: 'nb' },
};

function laneGroup(network, prefix, count = 3) {
  const arr = [];
  for (let i = 0; i < count; i += 1) arr.push(network.lanes.get(`${prefix}-${i}`));
  return arr;
}

export class TrafficEngine {
  constructor(network, options = {}) {
    this.network = network;
    this.demand = { ...DEFAULT_DEMAND, ...(options.demand || {}) };
    this.params = { ...DEFAULT_PARAMS, ...(options.params || {}) };
    this.seed = options.seed ?? 20261116;
    this.laneChangeEnabled = options.laneChangeEnabled ?? true;
    this.mergeYieldEnabled = options.mergeYieldEnabled ?? true;
    this.dt = options.dt ?? 0.1;
    this.reset();
  }

  reset() {
    this.rng = mulberry32(this.seed);
    this.time = 0;
    this.vehicles = [];
    this.nextId = 1;
    this.spawnAcc = { nb: 0, sb: 0, ewE: 0, ewW: 0, wn: 0, ne: 0 };
    this.completed = [];
    this.completedTimes = [];
    this.history = [];
    this.lastHistoryTime = -2;
    this.totalSpawned = 0;
    this.totalCompleted = 0;
    this.laneGroups = {
      nb: laneGroup(this.network, 'nb'),
      sb: laneGroup(this.network, 'sb'),
      ewE: laneGroup(this.network, 'ew-e'),
      ewW: laneGroup(this.network, 'ew-w'),
      wn: [this.network.lanes.get('ramp-wn')],
      ne: [this.network.lanes.get('ramp-ne')],
    };
    this.routePlan = {
      NB: { freeFlow: 520 / 22 },
      SB: { freeFlow: 520 / 22 },
      EW_E: { freeFlow: 520 / 16 },
      EW_W: { freeFlow: 520 / 16 },
      WN: { freeFlow: this.network.lanes.get('ramp-wn').length / 15 + 58 / 22 },
      NE: { freeFlow: 106 / 22 + this.network.lanes.get('ramp-ne').length / 15 + 70 / 16 },
    };
  }

  setDemand(demand) {
    this.demand = { ...this.demand, ...demand };
  }

  setConfig(cfg) {
    if (cfg.laneChangeEnabled !== undefined) this.laneChangeEnabled = cfg.laneChangeEnabled;
    if (cfg.mergeYieldEnabled !== undefined) this.mergeYieldEnabled = cfg.mergeYieldEnabled;
  }

  vehicleType(route) {
    const r = this.rng();
    if (route === 'WN' || route === 'NE') return r < 0.06 ? 'truck' : 'car';
    return r < 0.12 ? 'truck' : 'car';
  }

  spawnVehicle(route) {
    const typeName = this.vehicleType(route);
    const type = VEHICLE_TYPES[typeName];
    let lane;
    if (route === 'WN') lane = this.network.lanes.get('ramp-wn');
    else if (route === 'SB') lane = this.laneGroups.sb[Math.floor(this.rng() * 3)];
    else if (route === 'EW_E') lane = this.laneGroups.ewE[Math.floor(this.rng() * 3)];
    else if (route === 'EW_W') lane = this.laneGroups.ewW[Math.floor(this.rng() * 3)];
    else if (route === 'NE') lane = this.laneGroups.nb[2];
    else lane = this.laneGroups.nb[Math.floor(this.rng() * 3)];

    const entryGap = this.entryGap(lane);
    if (entryGap < 12) return false;

    const veh = {
      id: this.nextId++,
      route,
      stage: route === 'WN' ? 'wnRamp' : route === 'NE' ? 'nb' : 'main',
      laneId: lane.id,
      s: 0.2,
      v: Math.min(type.v0, lane.speedLimit) * (0.72 + 0.2 * this.rng()),
      a: 0,
      type: typeName,
      length: type.length * (typeName === 'truck' ? 0.92 + this.rng() * 0.16 : 1),
      width: type.width,
      height: type.height,
      spawnTime: this.time,
      freeFlow: this.routePlan[route].freeFlow * (typeName === 'truck' ? 1.08 : 1),
      laneFrom: null,
      laneBlend: 0,
      holdS: null,
      leaderGap: 999,
      leaderDv: 0,
      laneSpeedLimit: lane.speedLimit,
      x: 0,
      y: lane.y,
      z: 0,
      heading: 0,
      color: null,
    };
    this.vehicles.push(veh);
    this.totalSpawned += 1;
    this.positionVehicle(veh);
    return true;
  }

  entryGap(lane) {
    let minGap = 999;
    for (const v of this.vehicles) {
      if (v.laneId !== lane.id) continue;
      if (v.s < 28) minGap = Math.min(minGap, v.s - v.length);
    }
    return minGap;
  }

  positionVehicle(veh) {
    const lane = this.network.lanes.get(veh.laneId);
    const p = samplePolyline(lane, veh.s);
    veh.x = p.x;
    veh.y = p.y;
    veh.z = p.z;
    veh.heading = Math.atan2(p.tx, p.tz);
    veh.laneSpeedLimit = lane.speedLimit;
  }

  buildBuckets() {
    const map = new Map();
    for (const lane of this.network.lanes.values()) map.set(lane.id, []);
    for (const v of this.vehicles) map.get(v.laneId).push(v);
    for (const arr of map.values()) arr.sort((a, b) => a.s - b.s);
    return map;
  }

  findNeighbors(buckets, laneId, s, excludeId) {
    const arr = buckets.get(laneId) || [];
    let leader = null;
    let follower = null;
    for (const v of arr) {
      if (v.id === excludeId) continue;
      if (v.s >= s) {
        if (!leader || v.s < leader.s) leader = v;
      } else if (!follower || v.s > follower.s) {
        follower = v;
      }
    }
    return { leader, follower };
  }

  tryMerge(veh, targetLane, targetS, buckets, rampHold) {
    const target = this.findNeighbors(buckets, targetLane, targetS, veh.id);
    const aheadGap = target.leader ? target.leader.s - targetS - veh.length : 999;
    const behindGap = target.follower ? targetS - target.follower.s - target.follower.length : 999;
    const needAhead = Math.max(this.params.mergeGapAhead, veh.v * 1.0 + 4);
    const needBehind = Math.max(this.params.mergeGapBehind, (target.follower?.v ?? 0) * 1.0 + 4);
    if (aheadGap < needAhead || behindGap < needBehind) return false;

    veh.laneFrom = veh.laneId;
    veh.laneBlend = 1;
    veh.laneId = targetLane;
    veh.s = targetS;
    veh.holdS = null;
    veh.laneSpeedLimit = this.network.lanes.get(targetLane).speedLimit;
    this.positionVehicle(veh);
    return true;
  }

  step(dt = this.dt) {
    this.time += dt;
    const buckets = this.buildBuckets();

    for (const v of this.vehicles) {
      const lane = this.network.lanes.get(v.laneId);
      v.laneSpeedLimit = lane.speedLimit;
      const arr = buckets.get(v.laneId);
      const idx = arr.findIndex((x) => x.id === v.id);
      const leader = idx >= 0 && idx < arr.length - 1 ? arr[idx + 1] : null;
      let gap = leader ? leader.s - v.s - v.length : 999;
      v.leaderDv = leader ? v.v - leader.v : 0;
      v.leaderGap = gap;
      if (gap < 0.2) gap = 0.2;

      // 匝道汇入等待：在合流点前设置虚拟停止线，形成排队。
      if (v.holdS !== null) {
        const holdGap = v.holdS - v.s - v.length;
        if (holdGap < gap) {
          gap = Math.max(0.2, holdGap);
          v.leaderDv = v.v;
        }
      }

      const v0 = Math.min(VEHICLE_TYPES[v.type].v0, lane.speedLimit);
      const p = { ...this.params, aMax: VEHICLE_TYPES[v.type].aMax, b: VEHICLE_TYPES[v.type].b };
      v.a = idmAcceleration(v.v, v0, gap, v.leaderDv, p);
      v.v = clamp(v.v + v.a * dt, 0, v0 * 1.12);
      v.s += v.v * dt;
      if (v.laneBlend > 0) v.laneBlend = Math.max(0, v.laneBlend - dt * 1.6);
    }

    this.handleLaneChanges(buckets);
    this.handleTransitions(buckets);
    this.spawnVehicles(dt);
    this.vehicles = this.vehicles.filter((v) => !v.remove);
    this.resolveOverlaps();
    for (const v of this.vehicles) this.positionVehicle(v);
    this.updateHistory();
  }

  resolveOverlaps() {
    const buckets = this.buildBuckets();
    for (const arr of buckets.values()) {
      for (let i = arr.length - 2; i >= 0; i -= 1) {
        const follower = arr[i];
        const leader = arr[i + 1];
        const maxS = leader.s - follower.length - 0.18;
        if (follower.s > maxS) {
          follower.s = Math.max(0, maxS);
          follower.v = Math.min(follower.v, Math.max(0, leader.v * 0.92));
        }
      }
    }
  }

  handleLaneChanges(buckets) {
    if (!this.laneChangeEnabled) return;
    const usedTargets = new Set();
    for (const v of this.vehicles) {
      if (v.s < 14 || v.holdS !== null) continue;
      const lane = this.network.lanes.get(v.laneId);
      if (!lane.allowedLaneChange || lane.adjacent.length === 0) continue;
      if (Math.floor(v.id * 0.37 + this.time * 2) % 2 !== 0) continue;

      let force = false;
      if (v.route === 'NE' && v.laneId !== 'nb-2' && v.s > 45) force = true;
      const closeLeader = v.leaderGap < 55 || v.v < 0.82 * lane.speedLimit;
      if (!force && !closeLeader) continue;

      let best = null;
      for (const adjId of lane.adjacent) {
        if (usedTargets.has(adjId)) continue;
        const targetLane = this.network.lanes.get(adjId);
        const n = this.findNeighbors(buckets, adjId, v.s, v.id);
        let better = targetLane.speedLimit;
        if (n.leader) better = n.leader.s - v.s;
        if (!force && better < v.leaderGap + 10) continue;
        if (!laneChangeSafe(v, targetLane, n.leader, n.follower, this.params)) continue;
        if (!best || better > best.better) best = { targetLane, better };
      }
      if (best) {
        v.laneFrom = v.laneId;
        v.laneBlend = 1;
        v.laneId = best.targetLane.id;
        v.laneSpeedLimit = best.targetLane.speedLimit;
        usedTargets.add(best.targetLane.id);
        this.positionVehicle(v);
      }
    }
  }

  handleTransitions(buckets) {
    const nodes = this.network.nodes;
    const usedMerge = new Set();
    const usedRamp = new Set();
    for (const v of this.vehicles) {
      const lane = this.network.lanes.get(v.laneId);

      if (v.stage === 'wnRamp') {
        if (v.s > lane.length - 26) {
          const key = nodes.wnMerge.targetLane;
          if (usedMerge.has(key)) {
            v.holdS = lane.length - 2;
            continue;
          }
          const ok = this.mergeYieldEnabled
            ? this.tryMerge(v, nodes.wnMerge.targetLane, nodes.wnMerge.targetS, buckets, true)
            : this.forceMerge(v, nodes.wnMerge.targetLane, nodes.wnMerge.targetS);
          if (ok) {
            usedMerge.add(key);
            v.stage = 'main';
            v.route = 'NB';
            v.freeFlow = this.routePlan.NB.freeFlow;
          } else {
            v.holdS = lane.length - 2;
          }
        }
        if (v.s >= lane.length) v.s = lane.length - 0.2;
        continue;
      }

      if (v.stage === 'neRamp') {
        if (v.s > lane.length - 26) {
          const key = nodes.neMerge.targetLane;
          if (usedMerge.has(key)) {
            v.holdS = lane.length - 2;
            continue;
          }
          const ok = this.mergeYieldEnabled
            ? this.tryMerge(v, nodes.neMerge.targetLane, nodes.neMerge.targetS, buckets, true)
            : this.forceMerge(v, nodes.neMerge.targetLane, nodes.neMerge.targetS);
          if (ok) {
            usedMerge.add(key);
            v.stage = 'main';
            v.route = 'EW_E';
            v.freeFlow = this.routePlan.EW_E.freeFlow;
          } else {
            v.holdS = lane.length - 2;
          }
        }
        if (v.s >= lane.length) v.s = lane.length - 0.2;
        continue;
      }

      if (v.route === 'NE' && v.laneId === 'nb-2' && v.s >= nodes.neDiverge.s - 6) {
        const ramp = this.network.lanes.get(nodes.neDiverge.rampLane);
        if (usedRamp.has(ramp.id)) {
          v.holdS = nodes.neDiverge.s - 0.4;
          continue;
        }
        const n = this.findNeighbors(buckets, ramp.id, 0, v.id);
        const able = !n.leader || n.leader.s > v.length + 8;
        if (able) {
          usedRamp.add(ramp.id);
          v.laneFrom = v.laneId;
          v.laneBlend = 1;
          v.laneId = ramp.id;
          v.stage = 'neRamp';
          v.s = 0.2;
          v.holdS = null;
          v.laneSpeedLimit = ramp.speedLimit;
          this.positionVehicle(v);
          continue;
        }
        v.holdS = nodes.neDiverge.s - 0.4;
      }

      if (v.s >= lane.length) {
        v.remove = true;
        this.completeVehicle(v);
      }
    }
  }

  forceMerge(v, targetLane, targetS) {
    v.laneFrom = v.laneId;
    v.laneBlend = 1;
    v.laneId = targetLane;
    v.s = targetS;
    v.holdS = null;
    this.positionVehicle(v);
    return true;
  }

  completeVehicle(v) {
    this.totalCompleted += 1;
    const travelTime = this.time - v.spawnTime;
    const delay = Math.max(0, travelTime - v.freeFlow);
    this.completedTimes.push(this.time);
    this.completed.push({ time: this.time, delay, travelTime, type: v.type, route: v.route });
    if (this.completed.length > 600) this.completed.shift();
  }

  spawnVehicles(dt) {
    const rates = {
      nb: this.demand.nb,
      sb: this.demand.sb,
      ewE: this.demand.ewE,
      ewW: this.demand.ewW,
      wn: this.demand.wn,
      ne: this.demand.ne,
    };
    const routeByKey = { nb: 'NB', sb: 'SB', ewE: 'EW_E', ewW: 'EW_W', wn: 'WN', ne: 'NE' };
    for (const [key, rate] of Object.entries(rates)) {
      this.spawnAcc[key] += (Math.max(0, rate) / 3600) * dt;
      this.spawnAcc[key] = Math.min(this.spawnAcc[key], 4);
      let attempts = 0;
      while (this.spawnAcc[key] >= 1 && attempts < 4) {
        if (this.spawnVehicle(routeByKey[key])) this.spawnAcc[key] -= 1;
        else break;
        attempts += 1;
      }
    }
  }

  updateHistory() {
    if (this.time - this.lastHistoryTime < 2) return;
    this.lastHistoryTime = this.time;
    const s = this.getStats();
    this.history.push({
      t: Math.round(this.time * 10) / 10,
      speed: s.avgSpeed,
      flow: s.flow,
      delay: s.delay,
      queue: s.queue,
      rampQueue: s.rampQueue,
      active: s.active,
      density: s.density,
    });
    if (this.history.length > 180) this.history.shift();
  }

  getStats() {
    let sumV = 0;
    let nbCount = 0;
    let queueCount = 0;
    let rampQueue = 0;
    for (const v of this.vehicles) {
      sumV += v.v;
      if (v.laneId.startsWith('nb')) nbCount += 1;
      if (v.v < 2.0) {
        queueCount += 1;
        if (v.laneId === 'ramp-wn') rampQueue += 1;
      }
    }
    const active = this.vehicles.length;
    const avgSpeed = active ? (sumV / active) * 3.6 : 0;
    const windowStart = this.time - 60;
    const recent = this.completedTimes.filter((t) => t >= windowStart).length;
    const flow = this.time > 5 ? Math.round((recent * 3600) / Math.min(60, this.time)) : 0;
    const recentDelay = this.completed.filter((c) => c.time >= this.time - 120);
    const delay = recentDelay.length
      ? recentDelay.reduce((a, c) => a + c.delay, 0) / recentDelay.length
      : 0;
    return {
      time: this.time,
      active,
      avgSpeed,
      flow,
      delay,
      queue: queueCount,
      queueLength: Math.round(queueCount * 7.5),
      rampQueue,
      rampQueueLength: Math.round(rampQueue * 7.5),
      density: nbCount / (3 * 0.52),
      spawned: this.totalSpawned,
      completed: this.totalCompleted,
    };
  }

  getRenderVehicles() {
    return this.vehicles.map((v) => {
      let x = v.x;
      let y = v.y;
      let z = v.z;
      if (v.laneFrom && v.laneBlend > 0) {
        const oldLane = this.network.lanes.get(v.laneFrom);
        if (oldLane) {
          const p = samplePolyline(oldLane, Math.min(v.s, oldLane.length));
          x = p.x + (x - p.x) * (1 - v.laneBlend);
          y = p.y + (y - p.y) * (1 - v.laneBlend);
          z = p.z + (z - p.z) * (1 - v.laneBlend);
        }
      }
      return {
        id: v.id,
        x,
        y,
        z,
        heading: v.heading,
        speed: v.v,
        type: v.type,
        length: v.length,
        width: v.width,
      };
    });
  }
}

export function runHeadless(network, options = {}) {
  const engine = new TrafficEngine(network, options);
  const warmup = options.warmup ?? 180;
  const duration = options.duration ?? 600;
  const sampleEvery = options.sampleEvery ?? 10;
  const samples = [];
  const steps = Math.ceil((warmup + duration) / engine.dt);
  for (let i = 0; i < steps; i += 1) {
    engine.step();
    if (engine.time >= warmup && Math.round(engine.time * 10) % (sampleEvery * 10) === 0) {
      samples.push({ ...engine.getStats() });
    }
  }
  const steady = samples.filter((s) => s.time >= warmup + 120);
  const mean = (key) => (steady.length ? steady.reduce((a, s) => a + s[key], 0) / steady.length : 0);
  return {
    engine,
    samples,
    summary: {
      avgSpeed: mean('avgSpeed'),
      flow: mean('flow'),
      delay: mean('delay'),
      queue: mean('queueLength'),
      rampQueue: mean('rampQueueLength'),
      density: mean('density'),
      active: mean('active'),
      spawned: engine.totalSpawned,
      completed: engine.totalCompleted,
    },
  };
}
