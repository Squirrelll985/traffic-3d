// Three.js 场景：道路、桥梁、城市环境、车辆实例化渲染与相机控制。

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { mulberry32 } from '../sim/math.js';

const ASPHALT = 0x30363d;
const ASPHALT_LIGHT = 0x3a414a;
const CONCRETE = 0xb9bcc0;
const CONCRETE_DARK = 0x969ba0;
const MARKING = 0xf2f0e9;

function vec(x, y, z) {
  return new THREE.Vector3(x, y, z);
}

function centerlineFromLanes(lanes) {
  const n = lanes[0].points.length;
  const out = [];
  for (let i = 0; i < n; i += 1) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (const lane of lanes) {
      const p = lane.points[Math.min(i, lane.points.length - 1)];
      x += p.x;
      y += p.y;
      z += p.z;
    }
    out.push({ x: x / lanes.length, y: y / lanes.length, z: z / lanes.length });
  }
  return out;
}

function tangentAt(points, i) {
  const a = points[Math.max(0, i - 1)];
  const b = points[Math.min(points.length - 1, i + 1)];
  const tx = b.x - a.x;
  const tz = b.z - a.z;
  const n = Math.hypot(tx, tz) || 1;
  return { tx: tx / n, tz: tz / n };
}

function ribbonGeometry(points, width, yOffset = 0, side = 1) {
  const pos = [];
  const idx = [];
  const nor = [];
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    const { tx, tz } = tangentAt(points, i);
    const nx = -tz;
    const nz = tx;
    const hw = width / 2;
    pos.push(p.x + nx * hw, p.y + yOffset, p.z + nz * hw);
    pos.push(p.x - nx * hw, p.y + yOffset, p.z - nz * hw);
    nor.push(0, side, 0, 0, side, 0);
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (side > 0) idx.push(a, c, b, b, c, d);
    else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

function wallGeometry(points, width, yTop, height, side = 1) {
  const pos = [];
  const idx = [];
  const nor = [];
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    const { tx, tz } = tangentAt(points, i);
    const nx = -tz * side;
    const nz = tx * side;
    const hw = width / 2;
    pos.push(p.x + nx * hw, yTop, p.z + nz * hw);
    pos.push(p.x + nx * hw, yTop - height, p.z + nz * hw);
    nor.push(nx, 0, nz, nx, 0, nz);
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (side > 0) idx.push(a, b, c, b, d, c);
    else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

function dashGeometry(points, offset, y, width = 0.13, dash = 4.5, gap = 8.5) {
  const pos = [];
  const idx = [];
  let travelled = 0;
  let on = true;
  let segStart = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    travelled += d;
    const phase = travelled % (dash + gap);
    const shouldDraw = phase < dash;
    if (shouldDraw && (!on || i === 1)) {
      segStart = i - 1;
      on = true;
    }
    if (!shouldDraw && on) {
      const end = i - 1;
      for (let k = segStart; k < end; k += 1) {
        const p = points[k];
        const q = points[k + 1];
        const t = tangentAt(points, k);
        const nx = -t.tz;
        const nz = t.tx;
        const px = p.x + nx * offset;
        const pz = p.z + nz * offset;
        const qx = q.x + nx * offset;
        const qz = q.z + nz * offset;
        const base = pos.length / 3;
        pos.push(px - nx * width, p.y + y, pz - nz * width);
        pos.push(px + nx * width, p.y + y, pz + nz * width);
        pos.push(qx + nx * width, q.y + y, qz + nz * width);
        pos.push(qx - nx * width, q.y + y, qz - nz * width);
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      on = false;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function solidLine(points, offset, y, width = 0.16) {
  return ribbonGeometry(
    points.map((p, i) => {
      const t = tangentAt(points, i);
      return { x: p.x - t.tz * offset, y: p.y, z: p.z + t.tx * offset };
    }),
    width,
    y,
  );
}

function makeCanvasTexture(draw, size = 128) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#8eb4d4');
  g.addColorStop(0.45, '#c7d9e7');
  g.addColorStop(0.72, '#e7edf2');
  g.addColorStop(1, '#dfe6e8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class TrafficScene {
  constructor(container, network) {
    this.container = container;
    this.network = network;
    this.labels = [];
    this.followId = null;
    this.showLabels = true;
    this.maxVehicles = 700;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#d5e2ec');
    this.scene.fog = new THREE.Fog('#d5e2ec', 380, 760);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 1800);
    this.camera.position.set(230, 178, 276);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.domElement.className = 'label-layer';
    container.appendChild(this.labelRenderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 2, 20);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.minDistance = 28;
    this.controls.maxDistance = 900;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    this.clock = new THREE.Clock();
    this.cityRandom = mulberry32(77123);

    this.buildLighting();
    this.buildGround();
    this.buildRoads();
    this.buildCity();
    this.buildVehicles();
    this.buildLabels();
    this.resize();
  }

  buildLighting() {
    const hemi = new THREE.HemisphereLight(0xd9e9f7, 0x8e927c, 1.7);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff2d8, 2.55);
    sun.position.set(170, 230, 100);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = 300;
    sun.shadow.camera.left = -s;
    sun.shadow.camera.right = s;
    sun.shadow.camera.top = s;
    sun.shadow.camera.bottom = -s;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 620;
    sun.shadow.bias = -0.0004;
    this.scene.add(sun);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.22));

    const skyGeo = new THREE.SphereGeometry(900, 32, 16);
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, depthWrite: false });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));
  }

  buildGround() {
    const tex = makeCanvasTexture((ctx, size) => {
      ctx.fillStyle = '#9eae8e';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 500; i += 1) {
        const v = 140 + Math.floor(this.cityRandom() * 50);
        ctx.fillStyle = `rgba(${v - 10},${v},${v - 25},0.12)`;
        ctx.fillRect(this.cityRandom() * size, this.cityRandom() * size, 2, 2);
      }
    }, 256);
    tex.repeat.set(28, 28);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1100, 1100),
      new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.08;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const underpass = new THREE.Mesh(
      new THREE.PlaneGeometry(150, 70),
      new THREE.MeshBasicMaterial({ color: 0x3c4148, transparent: true, opacity: 0.28 }),
    );
    underpass.rotation.x = -Math.PI / 2;
    underpass.position.set(0, 0.01, 0);
    this.scene.add(underpass);
  }

  buildRoads() {
    const laneMat = new THREE.MeshStandardMaterial({ color: ASPHALT, roughness: 0.96, metalness: 0.02 });
    const groundMat = new THREE.MeshStandardMaterial({ color: ASPHALT_LIGHT, roughness: 0.97 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: CONCRETE, roughness: 0.88 });
    const concreteDark = new THREE.MeshStandardMaterial({ color: CONCRETE_DARK, roughness: 0.9 });
    const markMat = new THREE.MeshBasicMaterial({ color: MARKING, side: THREE.DoubleSide });

    for (const road of this.network.roads) {
      const lanes = road.laneIds.map((id) => this.network.lanes.get(id));
      const center = centerlineFromLanes(lanes);
      const isRamp = road.kind === 'ramp';
      const deckWidth = isRamp ? 7.4 : 12.2;
      const yTop = road.y + 0.035;

      const top = new THREE.Mesh(ribbonGeometry(center, deckWidth, 0.035), isRamp ? laneMat : groundMat);
      top.receiveShadow = true;
      this.scene.add(top);

      if (road.kind === 'viaduct' || isRamp) {
        const thickness = isRamp ? 0.85 : 1.15;
        const bottom = new THREE.Mesh(ribbonGeometry(center, deckWidth, -thickness, -1), concreteDark);
        this.scene.add(bottom);
        const sideA = new THREE.Mesh(wallGeometry(center, deckWidth, 0.02, thickness, 1), concreteMat);
        const sideB = new THREE.Mesh(wallGeometry(center, deckWidth, 0.02, thickness, -1), concreteMat);
        sideA.castShadow = true;
        sideB.castShadow = true;
        this.scene.add(sideA, sideB);
        this.addBarrier(center, deckWidth / 2 - 0.13, road.y + 0.9, 0.26, 0.85);
        this.addBarrier(center, -deckWidth / 2 + 0.13, road.y + 0.9, 0.26, 0.85);
        this.addPiers(center, road);
      }

      if (!isRamp) {
        const offsets = [-1.75, 1.75];
        for (const off of offsets) {
          const d = new THREE.Mesh(dashGeometry(center, off, yTop, 0.12, 4.2, 8.2), markMat);
          this.scene.add(d);
        }
        for (const off of [-5.0, 5.0]) {
          const line = new THREE.Mesh(solidLine(center, off, yTop, 0.18), markMat);
          this.scene.add(line);
        }
      } else {
        for (const off of [-2.55, 2.55]) {
          this.scene.add(new THREE.Mesh(solidLine(center, off, yTop, 0.16), markMat));
        }
      }
    }

    // 岳麓大道中央分隔带与两侧人行道
    const median = new THREE.Mesh(
      new THREE.BoxGeometry(520, 0.35, 2.1),
      new THREE.MeshStandardMaterial({ color: 0x55705a, roughness: 0.95 }),
    );
    median.position.set(0, 0.18, 0);
    median.receiveShadow = true;
    median.castShadow = true;
    this.scene.add(median);

    // 主线桥中央分隔墩，区分南北两幅桥面
    const bridgeMedian = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.95, 520),
      new THREE.MeshStandardMaterial({ color: 0xbfc2c4, roughness: 0.9 }),
    );
    bridgeMedian.position.set(0, 8.58, 0);
    bridgeMedian.castShadow = true;
    bridgeMedian.receiveShadow = true;
    this.scene.add(bridgeMedian);

    for (const z of [-13.2, 13.2]) {
      const walk = new THREE.Mesh(
        new THREE.BoxGeometry(520, 0.22, 4.6),
        new THREE.MeshStandardMaterial({ color: 0xc7c3b6, roughness: 0.96 }),
      );
      walk.position.set(0, 0.11, z);
      walk.receiveShadow = true;
      this.scene.add(walk);
    }

    // 桥下斑马线暗示路口位置，仅作环境提示
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xe7e3d8 });
    for (let i = 0; i < 9; i += 1) {
      for (const z of [-15.5, 15.5]) {
        const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 2.2), stripeMat);
        stripe.rotation.x = -Math.PI / 2;
        stripe.position.set(-18 + i * 4.5, 0.09, z);
        this.scene.add(stripe);
      }
    }
  }

  addBarrier(points, offset, height, thickness, topY) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0xc6c8c9, roughness: 0.9 });
    const step = 3.0;
    const count = Math.max(1, Math.floor(this.polyLength(points) / step));
    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    let travelled = 0;
    let di = 0;
    for (let i = 1; i < points.length && di < count; i += 1) {
      const a = points[i - 1];
      const b = points[i];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      travelled += d;
      const t = tangentAt(points, i);
      const nx = -t.tz;
      const nz = t.tx;
      while (travelled >= di * step && di < count) {
        const f = 1 - (travelled - di * step) / Math.max(1e-6, d);
        p.set(a.x + (b.x - a.x) * f + nx * offset, topY - 0.35, a.z + (b.z - a.z) * f + nz * offset);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(t.tx, t.tz));
        s.set(thickness, 0.7, step + 0.15);
        m.compose(p, q, s);
        inst.setMatrixAt(di, m);
        di += 1;
      }
    }
    inst.count = di;
    inst.instanceMatrix.needsUpdate = true;
    this.scene.add(inst);
  }

  polyLength(points) {
    let l = 0;
    for (let i = 1; i < points.length; i += 1) {
      l += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    }
    return l;
  }

  addPiers(points, road) {
    const step = road.kind === 'ramp' ? 34 : 46;
    const geo = new THREE.CylinderGeometry(1.35, 1.6, 1, 10);
    const mat = new THREE.MeshStandardMaterial({ color: 0xaeb2b5, roughness: 0.9 });
    const positions = [];
    let travelled = 0;
    let next = 22;
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1];
      const b = points[i];
      travelled += Math.hypot(b.x - a.x, b.z - a.z);
      if (travelled >= next && a.y > 1.4) {
        positions.push({ x: a.x, y: a.y, z: a.z });
        next += step;
      }
    }
    if (!positions.length) return;
    const inst = new THREE.InstancedMesh(geo, mat, positions.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const m = new THREE.Matrix4();
    positions.forEach((p, i) => {
      const h = Math.max(1, p.y - 1.2);
      m.compose(
        new THREE.Vector3(p.x, h / 2, p.z),
        new THREE.Quaternion(),
        new THREE.Vector3(1, h, 1),
      );
      inst.setMatrixAt(i, m);
    });
    inst.instanceMatrix.needsUpdate = true;
    this.scene.add(inst);

    const capGeo = new THREE.BoxGeometry(4.6, 0.7, 2.2);
    const caps = new THREE.InstancedMesh(capGeo, mat, positions.length);
    caps.castShadow = true;
    positions.forEach((p, i) => {
      m.compose(
        new THREE.Vector3(p.x, Math.max(0.4, p.y - 1.3), p.z),
        new THREE.Quaternion(),
        new THREE.Vector3(1, 1, 1),
      );
      caps.setMatrixAt(i, m);
    });
    caps.instanceMatrix.needsUpdate = true;
    this.scene.add(caps);
  }

  buildCity() {
    const windowTex = makeCanvasTexture((ctx, size) => {
      ctx.fillStyle = '#c9c6bd';
      ctx.fillRect(0, 0, size, size);
      for (let y = 4; y < size; y += 14) {
        for (let x = 4; x < size; x += 12) {
          const lit = this.cityRandom() > 0.8;
          ctx.fillStyle = lit ? 'rgba(255,238,196,0.85)' : 'rgba(84,104,120,0.55)';
          ctx.fillRect(x, y, 6, 8);
        }
      }
      ctx.strokeStyle = 'rgba(120,116,108,0.35)';
      ctx.strokeRect(0.5, 0.5, size - 1, size - 1);
    }, 128);

    const palette = [0xb7b0a3, 0xc9c4b8, 0xa9b0b6, 0xb4a99a, 0x9fa8ad, 0xd0c8b8];
    const rnd = this.cityRandom;
    let placed = 0;
    let guard = 0;
    while (placed < 46 && guard < 1800) {
      guard += 1;
      const x = (rnd() - 0.5) * 540;
      const z = (rnd() - 0.5) * 540;
      if (Math.abs(x) > 262 || Math.abs(z) > 262) continue;
      if (this.nearRoad(x, z, 34)) continue;
      const central = Math.max(Math.abs(x), Math.abs(z)) < 190;
      if (Math.max(Math.abs(x), Math.abs(z)) < 118) continue;
      const w = 10 + rnd() * 18;
      const d = 10 + rnd() * 18;
      if (this.overlaps(x, z, w, d)) continue;
      const h = central ? 9 + rnd() * 10 : 15 + rnd() * 38;
      this.addBuilding(x, z, w, d, h, palette[Math.floor(rnd() * palette.length)], windowTex);
      placed += 1;
    }

    this.addTrees(96);
    this.addStreetLights();
  }

  nearRoad(x, z, clearance) {
    for (const lane of this.network.lanes.values()) {
      for (let i = 0; i < lane.points.length; i += 4) {
        const p = lane.points[i];
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < clearance * clearance) return true;
      }
    }
    return false;
  }

  overlaps(x, z, w, d) {
    this._boxes = this._boxes || [];
    for (const b of this._boxes) {
      if (Math.abs(x - b.x) < (w + b.w) * 0.62 && Math.abs(z - b.z) < (d + b.d) * 0.62) return true;
    }
    this._boxes.push({ x, z, w, d });
    return false;
  }

  addBuilding(x, z, w, d, h, color, tex) {
    const map = tex.clone();
    map.needsUpdate = true;
    map.repeat.set(Math.max(1, Math.round(w / 9)), Math.max(1, Math.round(h / 12)));
    const mat = new THREE.MeshStandardMaterial({ color, map, roughness: 0.86, metalness: 0.02 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, h / 2, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.55, 1.4, d * 0.55),
      new THREE.MeshStandardMaterial({ color: 0x8d9297, roughness: 0.9 }),
    );
    cap.position.set(x, h + 0.7, z);
    cap.castShadow = true;
    this.scene.add(cap);

    if (h > 36) {
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 7, 6),
        new THREE.MeshStandardMaterial({ color: 0x7b8186 }),
      );
      mast.position.set(x + w * 0.18, h + 4.5, z);
      this.scene.add(mast);
    }
  }

  addTrees(count) {
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.26, 2.6, 6);
    const crownGeo = new THREE.IcosahedronGeometry(2.4, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x66513c, roughness: 1 });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x5f7d55, roughness: 1, flatShading: true });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, count);
    const rnd = this.cityRandom;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    let i = 0;
    let guard = 0;
    while (i < count && guard < 2000) {
      guard += 1;
      let x;
      let z;
      if (rnd() < 0.6) {
        x = (rnd() - 0.5) * 500;
        z = rnd() < 0.5 ? -17.5 - rnd() * 5 : 17.5 + rnd() * 5;
      } else {
        z = (rnd() - 0.5) * 500;
        x = rnd() < 0.5 ? -17 - rnd() * 5 : 17 + rnd() * 5;
      }
      if (Math.abs(x) > 250 || Math.abs(z) > 250) continue;
      if (this.nearRoad(x, z, 8)) continue;
      const s = 0.8 + rnd() * 0.55;
      m.compose(new THREE.Vector3(x, 1.3 * s, z), q, new THREE.Vector3(s, s, s));
      trunks.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(x, (2.5 + 2.0) * s, z), q, new THREE.Vector3(s, s * 1.2, s));
      crowns.setMatrixAt(i, m);
      i += 1;
    }
    trunks.count = i;
    crowns.count = i;
    trunks.castShadow = true;
    crowns.castShadow = true;
    this.scene.add(trunks, crowns);
  }

  addStreetLights() {
    const mat = new THREE.MeshStandardMaterial({ color: 0x6f757a, roughness: 0.7 });
    const geo = new THREE.CylinderGeometry(0.09, 0.12, 8.5, 6);
    const headGeo = new THREE.BoxGeometry(1.1, 0.16, 0.38);
    const count = 18;
    const posts = new THREE.InstancedMesh(geo, mat, count);
    const heads = new THREE.InstancedMesh(headGeo, mat, count);
    const m = new THREE.Matrix4();
    let i = 0;
    for (let x = -220; x <= 220 && i < count; x += 52) {
      for (const z of [-16.2, 16.2]) {
        if (i >= count) break;
        m.makeTranslation(x, 4.2, z);
        posts.setMatrixAt(i, m);
        m.makeTranslation(x, 8.4, z + (z > 0 ? -0.8 : 0.8));
        heads.setMatrixAt(i, m);
        i += 1;
      }
    }
    posts.count = i;
    heads.count = i;
    this.scene.add(posts, heads);
  }

  buildVehicles() {
    const bodyGeo = new THREE.BoxGeometry(1.0, 0.52, 1.0);
    bodyGeo.translate(0, 0.52, 0);
    const cabinGeo = new THREE.BoxGeometry(0.8, 0.48, 0.46);
    cabinGeo.translate(0, 1.02, -0.05);

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.22 });
    const cabinMat = new THREE.MeshStandardMaterial({ color: 0x1b2834, roughness: 0.25, metalness: 0.55 });
    this.vehicleBodies = new THREE.InstancedMesh(bodyGeo, bodyMat, this.maxVehicles);
    this.vehicleCabins = new THREE.InstancedMesh(cabinGeo, cabinMat, this.maxVehicles);
    this.vehicleBodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.vehicleCabins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.vehicleBodies.castShadow = true;
    this.vehicleBodies.receiveShadow = true;
    this.vehicleCabins.castShadow = true;
    this.vehicleBodies.frustumCulled = false;
    this.vehicleCabins.frustumCulled = false;
    this.vehicleBodies.count = 0;
    this.vehicleCabins.count = 0;
    this.scene.add(this.vehicleBodies, this.vehicleCabins);

    this.speedColors = [
      { v: 0, c: new THREE.Color('#d84a3a') },
      { v: 6, c: new THREE.Color('#e8792f') },
      { v: 12, c: new THREE.Color('#e6b23c') },
      { v: 18, c: new THREE.Color('#42c9b2') },
      { v: 26, c: new THREE.Color('#3f9fd8') },
    ];
  }

  colorForSpeed(v) {
    const stops = this.speedColors;
    if (v <= stops[0].v) return stops[0].c;
    for (let i = 1; i < stops.length; i += 1) {
      if (v <= stops[i].v) {
        const t = (v - stops[i - 1].v) / (stops[i].v - stops[i - 1].v);
        return stops[i - 1].c.clone().lerp(stops[i].c, t);
      }
    }
    return stops[stops.length - 1].c;
  }

  updateVehicles(vehicles) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const n = Math.min(vehicles.length, this.maxVehicles);
    for (let i = 0; i < n; i += 1) {
      const v = vehicles[i];
      const isTruck = v.type === 'truck';
      p.set(v.x, v.y + 0.04, v.z);
      q.setFromAxisAngle(up, v.heading);
      const widthScale = isTruck ? 2.2 : 1.82;
      const lengthScale = isTruck ? 8.2 : 4.35;
      const heightScale = isTruck ? 2.6 : 1.0;
      s.set(widthScale, heightScale, lengthScale);
      m.compose(p, q, s);
      this.vehicleBodies.setMatrixAt(i, m);
      this.vehicleBodies.setColorAt(i, this.colorForSpeed(v.speed));
      s.set(widthScale * 0.94, heightScale, lengthScale * 0.54);
      const offset = isTruck ? lengthScale * 0.28 : -0.1;
      p.set(v.x + Math.sin(v.heading) * offset, v.y + 0.04, v.z + Math.cos(v.heading) * offset);
      m.compose(p, q, s);
      this.vehicleCabins.setMatrixAt(i, m);
    }
    this.vehicleBodies.count = n;
    this.vehicleCabins.count = n;
    this.vehicleBodies.instanceMatrix.needsUpdate = true;
    this.vehicleCabins.instanceMatrix.needsUpdate = true;
    if (this.vehicleBodies.instanceColor) this.vehicleBodies.instanceColor.needsUpdate = true;
  }

  buildLabels() {
    const add = (text, x, y, z, cls = '') => {
      const div = document.createElement('div');
      div.className = `map-label ${cls}`;
      div.textContent = text;
      const obj = new CSS2DObject(div);
      obj.position.set(x, y, z);
      this.scene.add(obj);
      this.labels.push(obj);
    };
    add('西二环 · 北行', 26, 18, 190, 'major');
    add('西二环 · 南行', -26, 18, -178, 'major');
    add('岳麓大道 · 东行', 218, 8, -20, 'major');
    add('岳麓大道 · 西行', -218, 8, 20, 'major');
    add('西→北 匝道', 78, 16, 48, 'ramp');
    add('北→东 匝道', 78, 10, -70, 'ramp');
    add('涧塘立交', 2, 24, 8, 'node');
  }

  setLabelsVisible(visible) {
    this.showLabels = visible;
    this.labelRenderer.domElement.style.display = visible ? 'block' : 'none';
  }

  setView(name) {
    this.followId = null;
    if (name === 'overview') {
      this.camera.position.set(230, 178, 276);
      this.controls.target.set(0, 2, 20);
    } else if (name === 'top') {
      this.camera.position.set(0, 610, 2);
      this.controls.target.set(0, 0, 0);
    } else if (name === 'ramp') {
      this.camera.position.set(128, 62, 165);
      this.controls.target.set(34, 7, 92);
    } else if (name === 'bridge') {
      this.camera.position.set(74, 23, -44);
      this.controls.target.set(0, 7, 6);
    }
    this.controls.update();
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.labelRenderer.setSize(w, h);
  }

  render() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    if (this.showLabels) this.labelRenderer.render(this.scene, this.camera);
  }
}
