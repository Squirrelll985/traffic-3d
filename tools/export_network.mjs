// 导出车道中心线，供路网示意图与文档绘图使用。
import fs from 'node:fs';
import path from 'node:path';
import { buildNetwork } from '../src/sim/network.js';

const network = buildNetwork();
const lanes = {};
for (const [id, lane] of network.lanes) {
  lanes[id] = {
    id,
    road: lane.road,
    kind: lane.kind,
    index: lane.index,
    width: lane.width,
    length: lane.length,
    points: lane.points.map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) })),
  };
}
const out = process.argv[2] || path.resolve('output/network.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ lanes, nodes: network.nodes, meta: network.meta }, null, 2));
console.log(`saved ${out}`);
