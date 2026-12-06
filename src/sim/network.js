// 路网抽象：以涧塘立交节点为原型，保留西二环南北主线、岳麓大道东西向地面道路
// 以及西→北、北→东两条转向匝道。几何为仿真用示意比例，不作为工程设计依据。

import { catmullRom, makePolyline, samplePolyline } from './math.js';

const MAIN_HALF = 260;
const BRIDGE_Y = 8.0;

function straightLane(id, x0, z0, x1, z1, y, opts) {
  const raw = [
    { x: x0, y, z: z0 },
    { x: x1, y, z: z1 },
  ];
  return makeLane(id, raw, opts);
}

function makeLane(id, raw, opts) {
  const poly = makePolyline(raw, 2.0);
  const mid = samplePolyline(poly, poly.length / 2);
  return {
    id,
    road: opts.road,
    kind: opts.kind || 'main',
    index: opts.index,
    width: opts.width ?? 3.6,
    speedLimit: opts.speedLimit,
    y: mid.y,
    points: poly.points,
    cum: poly.cum,
    length: poly.length,
    adjacent: opts.adjacent || [],
    label: opts.label || '',
  };
}

export function buildNetwork() {
  const lanes = new Map();
  const roads = [];

  const nbAdj = [['nb-1'], ['nb-0', 'nb-2'], ['nb-1']];
  const sbAdj = [['sb-1'], ['sb-0', 'sb-2'], ['sb-1']];
  const ewEAdj = [['ew-e-1'], ['ew-e-0', 'ew-e-2'], ['ew-e-1']];
  const ewWAdj = [['ew-w-1'], ['ew-w-0', 'ew-w-2'], ['ew-w-1']];

  for (let i = 0; i < 3; i += 1) {
    const x = 1.75 + i * 3.5;
    lanes.set(
      `nb-${i}`,
      straightLane(`nb-${i}`, x, -MAIN_HALF, x, MAIN_HALF, BRIDGE_Y, {
        road: 'nb',
        kind: 'viaduct',
        index: i,
        speedLimit: 22,
        adjacent: nbAdj[i],
        label: '西二环 北行',
      }),
    );
  }

  for (let i = 0; i < 3; i += 1) {
    const x = -1.75 - i * 3.5;
    lanes.set(
      `sb-${i}`,
      straightLane(`sb-${i}`, x, MAIN_HALF, x, -MAIN_HALF, BRIDGE_Y, {
        road: 'sb',
        kind: 'viaduct',
        index: i,
        speedLimit: 22,
        adjacent: sbAdj[i],
        label: '西二环 南行',
      }),
    );
  }

  for (let i = 0; i < 3; i += 1) {
    const z = -1.75 - i * 3.5;
    lanes.set(
      `ew-e-${i}`,
      straightLane(`ew-e-${i}`, -MAIN_HALF, z, MAIN_HALF, z, 0.08, {
        road: 'ew-e',
        kind: 'ground',
        index: i,
        speedLimit: 16,
        adjacent: ewEAdj[i],
        label: '岳麓大道 东行',
      }),
    );
  }

  for (let i = 0; i < 3; i += 1) {
    const z = 1.75 + i * 3.5;
    lanes.set(
      `ew-w-${i}`,
      straightLane(`ew-w-${i}`, MAIN_HALF, z, -MAIN_HALF, z, 0.08, {
        road: 'ew-w',
        kind: 'ground',
        index: i,
        speedLimit: 16,
        adjacent: ewWAdj[i],
        label: '岳麓大道 西行',
      }),
    );
  }

  // 西→北匝道：起于岳麓大道西行右侧，向东北展线，在主线桥东侧并行后汇入北行外侧车道。
  const wnRaw = catmullRom(
    [
      { x: 208, y: 0.25, z: 12.4 },
      { x: 186, y: 0.35, z: 12.6 },
      { x: 162, y: 0.65, z: 13.1 },
      { x: 138, y: 1.35, z: 14.5 },
      { x: 116, y: 2.35, z: 17.6 },
      { x: 96, y: 3.55, z: 23.5 },
      { x: 79, y: 4.75, z: 33.0 },
      { x: 66, y: 5.85, z: 46.5 },
      { x: 57, y: 6.75, z: 63.0 },
      { x: 51, y: 7.45, z: 82.0 },
      { x: 47, y: 7.9, z: 103.0 },
      { x: 42, y: 8.0, z: 125.0 },
      { x: 33, y: 8.0, z: 146.0 },
      { x: 22, y: 8.0, z: 164.0 },
      { x: 13.5, y: 8.0, z: 178.0 },
      { x: 9.2, y: 8.0, z: 187.0 },
      { x: 8.75, y: 8.0, z: 202.0 },
      { x: 8.75, y: 8.0, z: 218.0 },
    ],
    22,
  );
  lanes.set(
    'ramp-wn',
    makeLane('ramp-wn', wnRaw, {
      road: 'ramp-wn',
      kind: 'ramp',
      index: 0,
      width: 6.4,
      speedLimit: 15,
      label: '西→北 匝道',
    }),
  );

  // 北→东匝道：在北侧分流，向东南降坡，接入岳麓大道东行外侧车道。
  const neRaw = catmullRom(
    [
      { x: 8.75, y: 8.0, z: -154 },
      { x: 10.5, y: 7.95, z: -148 },
      { x: 18, y: 7.7, z: -140 },
      { x: 30, y: 7.1, z: -128 },
      { x: 44, y: 6.2, z: -112 },
      { x: 58, y: 5.1, z: -94 },
      { x: 71, y: 3.8, z: -74 },
      { x: 82, y: 2.5, z: -52 },
      { x: 91, y: 1.3, z: -31 },
      { x: 99, y: 0.5, z: -17 },
      { x: 110, y: 0.16, z: -10.2 },
      { x: 128, y: 0.08, z: -8.75 },
      { x: 154, y: 0.08, z: -8.75 },
      { x: 190, y: 0.08, z: -8.75 },
    ],
    22,
  );
  lanes.set(
    'ramp-ne',
    makeLane('ramp-ne', neRaw, {
      road: 'ramp-ne',
      kind: 'ramp',
      index: 0,
      width: 6.4,
      speedLimit: 15,
      label: '北→东 匝道',
    }),
  );

  roads.push(
    {
      id: 'nb',
      name: '西二环北行主线',
      kind: 'viaduct',
      laneIds: ['nb-0', 'nb-1', 'nb-2'],
      y: BRIDGE_Y,
      center: 'nb',
      width: 11.4,
    },
    {
      id: 'sb',
      name: '西二环南行主线',
      kind: 'viaduct',
      laneIds: ['sb-0', 'sb-1', 'sb-2'],
      y: BRIDGE_Y,
      center: 'sb',
      width: 11.4,
    },
    {
      id: 'ew-e',
      name: '岳麓大道东行',
      kind: 'ground',
      laneIds: ['ew-e-0', 'ew-e-1', 'ew-e-2'],
      y: 0.08,
      center: 'ew-e',
      width: 11.4,
    },
    {
      id: 'ew-w',
      name: '岳麓大道西行',
      kind: 'ground',
      laneIds: ['ew-w-0', 'ew-w-1', 'ew-w-2'],
      y: 0.08,
      center: 'ew-w',
      width: 11.4,
    },
    {
      id: 'ramp-wn',
      name: '西→北匝道',
      kind: 'ramp',
      laneIds: ['ramp-wn'],
      y: 8,
      center: 'ramp-wn',
      width: 6.4,
    },
    {
      id: 'ramp-ne',
      name: '北→东匝道',
      kind: 'ramp',
      laneIds: ['ramp-ne'],
      y: 8,
      center: 'ramp-ne',
      width: 6.4,
    },
  );

  const zToNbS = (z) => z + MAIN_HALF;
  const xToEwS = (x) => x + MAIN_HALF;

  const nodes = {
    wnMerge: {
      rampLane: 'ramp-wn',
      targetLane: 'nb-2',
      targetS: zToNbS(202),
      stopS: lanes.get('ramp-wn').length - 1.5,
      label: '西→北匝道汇入点',
    },
    neDiverge: {
      lane: 'nb-2',
      rampLane: 'ramp-ne',
      s: zToNbS(-154),
      label: '北→东匝道分流点',
    },
    neMerge: {
      rampLane: 'ramp-ne',
      targetLane: 'ew-e-2',
      targetS: xToEwS(190),
      stopS: lanes.get('ramp-ne').length - 1.5,
      label: '北→东匝道汇入点',
    },
  };

  for (const lane of lanes.values()) {
    if (lane.kind === 'viaduct' || lane.kind === 'ground') {
      lane.allowedLaneChange = true;
    }
  }

  return {
    lanes,
    roads,
    nodes,
    bounds: { minX: -300, maxX: 300, minZ: -300, maxZ: 300 },
    meta: {
      mainHalf: MAIN_HALF,
      bridgeY: BRIDGE_Y,
      nbMergeZ: 202,
      neDivergeZ: -154,
      neMergeX: 190,
    },
  };
}
