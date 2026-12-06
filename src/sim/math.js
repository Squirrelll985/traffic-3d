// 基础数学与随机数工具。仿真使用固定随机种子，保证实验可复现。

export function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Catmull-Rom 插值，返回等参数采样点。曲线用于匝道和道路中心线。
export function catmullRom(points, divisions = 18) {
  if (points.length < 2) return points.map((p) => ({ ...p }));
  const pts = [points[0], ...points, points[points.length - 1]];
  const out = [];
  for (let i = 1; i < pts.length - 2; i += 1) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2];
    for (let j = 0; j < divisions; j += 1) {
      const t = j / divisions;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a, b, c, d) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({
        x: f(p0.x, p1.x, p2.x, p3.x),
        y: f(p0.y, p1.y, p2.y, p3.y),
        z: f(p0.z, p1.z, p2.z, p3.z),
      });
    }
  }
  out.push({ ...points[points.length - 1] });
  return out;
}

function cumulative(raw) {
  const cum = [0];
  for (let i = 1; i < raw.length; i += 1) {
    const a = raw[i - 1];
    const b = raw[i];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  return cum;
}

function pointAtDistance(raw, cum, d) {
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const seg = Math.max(1e-9, cum[hi] - cum[lo]);
  const t = (d - cum[lo]) / seg;
  const a = raw[lo];
  const b = raw[hi];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

// 按弧长重采样，生成约 step 米间距的折线及累计长度。
export function makePolyline(rawPoints, step = 2.5) {
  const raw = [];
  for (let i = 0; i < rawPoints.length; i += 1) {
    const p = rawPoints[i];
    if (i === 0 || Math.hypot(p.x - raw[i - 1].x, p.y - raw[i - 1].y, p.z - raw[i - 1].z) > 1e-6) {
      raw.push({ ...p });
    }
  }
  if (raw.length < 2) return { points: raw, cum: [0], length: 0 };
  const cum = cumulative(raw);
  const total = cum[cum.length - 1];
  const count = Math.max(1, Math.ceil(total / step));
  const points = [];
  for (let i = 0; i <= count; i += 1) points.push(pointAtDistance(raw, cum, (total * i) / count));
  const rc = [0];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    rc.push(rc[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  return { points, cum: rc, length: rc[rc.length - 1] };
}

export function samplePolyline(poly, s) {
  const { points, cum, length } = poly;
  const d = clamp(s, 0, length);
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const seg = Math.max(1e-9, cum[hi] - cum[lo]);
  const t = clamp((d - cum[lo]) / seg, 0, 1);
  const a = points[lo];
  const b = points[hi];
  const x = lerp(a.x, b.x, t);
  const y = lerp(a.y, b.y, t);
  const z = lerp(a.z, b.z, t);
  let tx = b.x - a.x;
  let ty = b.y - a.y;
  let tz = b.z - a.z;
  const n = Math.hypot(tx, ty, tz) || 1;
  tx /= n;
  ty /= n;
  tz /= n;
  return { x, y, z, tx, ty, tz };
}

export function distance2D(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}
