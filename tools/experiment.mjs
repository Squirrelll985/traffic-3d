// 无渲染批量实验：输出不同需求水平下的稳态指标，供论文图表使用。
import fs from 'node:fs';
import path from 'node:path';
import { buildNetwork } from '../src/sim/network.js';
import { runHeadless } from '../src/sim/engine.js';

const network = buildNetwork();
const scenarios = [
  { id: 'S1', name: '基准场景', multiplier: 1.0 },
  { id: 'S2', name: '流量增加10%', multiplier: 1.1 },
  { id: 'S3', name: '流量增加20%', multiplier: 1.2 },
  { id: 'S4', name: '流量增加30%', multiplier: 1.3 },
];

const base = { nb: 3400, sb: 3000, ewE: 1800, ewW: 1800, wn: 1100, ne: 550 };
const out = [];
for (const sc of scenarios) {
  const demand = Object.fromEntries(
    Object.entries(base).map(([k, v]) => [k, Math.round(v * sc.multiplier)]),
  );
  const result = runHeadless(network, {
    demand,
    seed: 20261116,
    warmup: 180,
    duration: 600,
    laneChangeEnabled: true,
    mergeYieldEnabled: true,
  });
  out.push({
    ...sc,
    demand,
    summary: result.summary,
    samples: result.samples.map((s) => ({
      t: s.time,
      speed: s.avgSpeed,
      flow: s.flow,
      delay: s.delay,
      queue: s.queueLength,
      rampQueue: s.rampQueueLength,
    })),
  });
  console.log(
    `${sc.id} ${sc.name}: speed=${result.summary.avgSpeed.toFixed(1)} km/h, ` +
      `flow=${result.summary.flow.toFixed(0)}, delay=${result.summary.delay.toFixed(1)} s, ` +
      `queue=${result.summary.queue.toFixed(0)} m, rampQueue=${result.summary.rampQueue.toFixed(0)} m, ` +
      `active=${result.summary.active.toFixed(0)}`,
  );
}

const dir = process.argv[2] || path.resolve('output');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'experiment.json'), JSON.stringify(out, null, 2));
console.log(`saved to ${path.join(dir, 'experiment.json')}`);
