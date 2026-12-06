import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNetwork } from '../src/sim/network.js';
import { TrafficEngine } from '../src/sim/engine.js';

function run(seconds, options = {}) {
  const network = buildNetwork();
  const engine = new TrafficEngine(network, options);
  const steps = Math.ceil(seconds / engine.dt);
  let minGap = Infinity;
  let worstLane = '';
  for (let i = 0; i < steps; i += 1) {
    engine.step();
    for (const [laneId, arr] of engine.buildBuckets()) {
      for (let j = 0; j < arr.length - 1; j += 1) {
        const gap = arr[j + 1].s - arr[j].s - arr[j].length;
        if (gap < minGap) {
          minGap = gap;
          worstLane = laneId;
        }
      }
    }
  }
  return { engine, minGap, worstLane };
}

test('路网包含 14 条车道且长度为正', () => {
  const network = buildNetwork();
  assert.equal(network.lanes.size, 14);
  for (const lane of network.lanes.values()) {
    assert.ok(lane.length > 20, lane.id);
    assert.ok(lane.points.length > 2, lane.id);
  }
});

test('仿真 600 s 不产生 NaN 或车辆重叠', () => {
  const { engine, minGap } = run(600, { seed: 12345 });
  assert.ok(engine.totalCompleted > 500);
  assert.ok(engine.vehicles.length > 0);
  for (const v of engine.vehicles) {
    assert.ok(Number.isFinite(v.s) && Number.isFinite(v.v), `车辆 ${v.id} 状态异常`);
  }
  assert.ok(minGap > 0.1, `最小车头间距 ${minGap}`);
});

test('车辆数守恒：到达数 + 在途数 = 生成数', () => {
  const { engine } = run(300, { seed: 2468 });
  assert.equal(engine.totalSpawned, engine.totalCompleted + engine.vehicles.length);
});

test('相同随机种子结果可复现', () => {
  const a = run(240, { seed: 77 }).engine.getStats();
  const b = run(240, { seed: 77 }).engine.getStats();
  assert.equal(a.active, b.active);
  assert.equal(a.avgSpeed.toFixed(3), b.avgSpeed.toFixed(3));
  assert.equal(a.flow, b.flow);
});

test('关闭换道与让行后仍可稳定运行', () => {
  const { engine, minGap } = run(300, {
    seed: 99,
    laneChangeEnabled: false,
    mergeYieldEnabled: false,
  });
  assert.ok(engine.totalCompleted > 200);
  assert.ok(minGap > 0.1);
});
