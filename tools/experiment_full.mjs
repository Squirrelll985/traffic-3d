// 论文用完整实验：需求敏感性、模型假设对比、匝道流量敏感性。
// 每个场景运行 3 个随机种子，输出均值与标准差。
import fs from 'node:fs';
import path from 'node:path';
import { buildNetwork } from '../src/sim/network.js';
import { runHeadless } from '../src/sim/engine.js';

const network = buildNetwork();
const BASE = { nb: 3400, sb: 3000, ewE: 1800, ewW: 1800, wn: 1100, ne: 550 };
const SEEDS = [20261116, 20261117, 20261118];

function scale(base, multiplier, wnOverride) {
  const out = {};
  for (const [k, v] of Object.entries(base)) out[k] = Math.round(v * multiplier);
  if (wnOverride !== undefined) out.wn = wnOverride;
  return out;
}

const scenarios = [
  { id: 'S1', name: '基准场景', multiplier: 1.0, wn: 1100 },
  { id: 'S2', name: '早高峰', multiplier: 1.15, wn: 1265 },
  { id: 'S3', name: '大流量', multiplier: 1.3, wn: 1430 },
  { id: 'S4', name: '关闭换道', multiplier: 1.0, wn: 1100, lane: false },
  { id: 'S5', name: '关闭让行', multiplier: 1.0, wn: 1100, yield: false },
  { id: 'S6', name: '匝道流量-30%', multiplier: 1.0, wn: 770 },
  { id: 'S7', name: '匝道流量+30%', multiplier: 1.0, wn: 1430 },
];

const metricKeys = ['avgSpeed', 'flow', 'delay', 'queue', 'rampQueue', 'density', 'active'];
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const std = (arr) => {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / (arr.length - 1));
};

const results = [];
for (const sc of scenarios) {
  const demand = scale(BASE, sc.multiplier, sc.wn);
  const runs = [];
  const start = performance.now();
  for (const seed of SEEDS) {
    const r = runHeadless(network, {
      demand,
      seed,
      warmup: 180,
      duration: 600,
      sampleEvery: 10,
      laneChangeEnabled: sc.lane ?? true,
      mergeYieldEnabled: sc.yield ?? true,
    });
    runs.push(r);
  }
  const elapsed = (performance.now() - start) / 1000;
  const summary = {};
  for (const key of metricKeys) {
    const values = runs.map((r) => r.summary[key]);
    summary[key] = { mean: mean(values), std: std(values) };
  }
  results.push({
    id: sc.id,
    name: sc.name,
    multiplier: sc.multiplier,
    demand,
    totalDemand: Object.values(demand).reduce((a, b) => a + b, 0),
    laneChange: sc.lane ?? true,
    mergeYield: sc.yield ?? true,
    seeds: SEEDS,
    runtimeSec: elapsed,
    summary,
    baseSeries: runs[0].samples.map((s) => ({
      t: s.time,
      speed: s.avgSpeed,
      flow: s.flow,
      delay: s.delay,
      queue: s.queueLength,
      rampQueue: s.rampQueueLength,
      active: s.active,
    })),
  });
  console.log(
    `${sc.id} ${sc.name}: ${summary.avgSpeed.mean.toFixed(1)}±${summary.avgSpeed.std.toFixed(1)} km/h, ` +
      `delay=${summary.delay.mean.toFixed(1)} s, queue=${summary.queue.mean.toFixed(0)} m, ` +
      `rampQ=${summary.rampQueue.mean.toFixed(0)} m, ${elapsed.toFixed(2)} s`,
  );
}

const out = path.resolve(process.argv[2] || 'output/experiment_full.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ seeds: SEEDS, base: BASE, scenarios: results }, null, 2));
console.log(`saved ${out}`);
