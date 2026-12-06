import { DEFAULT_DEMAND, TrafficEngine } from './sim/engine.js';
import { buildNetwork } from './sim/network.js';
import { TrafficScene } from './render/scene.js';

const network = buildNetwork();
const engine = new TrafficEngine(network, { demand: DEFAULT_DEMAND, seed: 20261116 });
const scene = new TrafficScene(document.getElementById('scene'), network);

let running = true;
let speedMultiplier = 1;
let demandFactor = 1;
let rampDemand = 1100;
let lastFrame = performance.now();
let accumulator = 0;
let fpsAcc = 0;
let fpsFrames = 0;
let lastMetricUpdate = 0;

const $ = (id) => document.getElementById(id);
const fmt = (n, digits = 0) =>
  Number(n).toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });

function applyDemand() {
  engine.setDemand({
    nb: Math.round(3400 * demandFactor),
    sb: Math.round(3000 * demandFactor),
    ewE: Math.round(1800 * demandFactor),
    ewW: Math.round(1800 * demandFactor),
    wn: Math.round(rampDemand),
    ne: Math.round(550 * demandFactor),
  });
  $('demandValue').textContent = `${demandFactor.toFixed(2)}×`;
  $('rampValue').textContent = `${fmt(rampDemand)} 辆/h`;
}

function warmup(seconds = 180) {
  const steps = Math.ceil(seconds / engine.dt);
  for (let i = 0; i < steps; i += 1) engine.step();
  scene.updateVehicles(engine.getRenderVehicles());
}

function setRunning(next) {
  running = next;
  $('runState').textContent = running ? '仿真运行中' : '仿真已暂停';
  $('playText').textContent = running ? '暂停' : '继续';
  $('playBtn').querySelector('.icon').textContent = running ? '❚❚' : '▶';
}

function formatClock(seconds) {
  const s = Math.floor(seconds % 60);
  const m = Math.floor(seconds / 60) % 60;
  const h = Math.floor(seconds / 3600);
  return h > 0 ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function updateMetrics() {
  const s = engine.getStats();
  $('avgSpeed').textContent = s.avgSpeed.toFixed(1);
  $('flowValue').textContent = fmt(s.flow);
  $('delayValue').textContent = s.delay.toFixed(1);
  $('queueValue').textContent = fmt(s.queueLength);
  $('activeValue').textContent = fmt(s.active);
  $('densityValue').textContent = `${s.density.toFixed(1)} 辆/km·车道`;
  $('simClock').textContent = formatClock(engine.time);

  const h = engine.history;
  if (h.length > 12) {
    const old = h[Math.max(0, h.length - 12)].speed;
    const diff = s.avgSpeed - old;
    const trend = $('speedTrend');
    trend.textContent = `${diff >= 0 ? '+' : ''}${diff.toFixed(1)}`;
    trend.classList.toggle('down', diff < -0.2);
  }

  const bars = [...document.querySelectorAll('#densityBars i')];
  const recent = h.slice(-8);
  bars.forEach((bar, i) => {
    const item = recent[i];
    const ratio = item ? Math.max(0.08, Math.min(1, item.speed / 72)) : 0.1;
    bar.style.height = `${Math.round(ratio * 100)}%`;
    bar.style.opacity = item ? '1' : '0.35';
  });
  drawChart();
}

function drawChart() {
  const canvas = $('speedChart');
  const dpr = Math.min(window.devicePixelRatio, 2);
  const rect = canvas.getBoundingClientRect();
  if (canvas.width !== Math.round(rect.width * dpr)) {
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
  }
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const data = engine.history.slice(-60);
  const min = 0;
  const max = 80;
  const left = 6;
  const right = w - 4;
  const top = 8;
  const bottom = h - 16;

  ctx.strokeStyle = 'rgba(190, 220, 235, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const y = top + ((bottom - top) * i) / 4;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillStyle = 'rgba(190, 215, 225, 0.42)';
    ctx.font = `${9 * dpr}px "Times New Roman"`;
    ctx.fillText(String(max - ((max - min) * i) / 4), left + 2, y - 2);
  }

  if (data.length < 2) return;
  const xFor = (i) => left + ((right - left) * i) / Math.max(1, data.length - 1);
  const yFor = (v) => bottom - ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * (bottom - top);

  const grad = ctx.createLinearGradient(0, top, 0, bottom);
  grad.addColorStop(0, 'rgba(95, 211, 196, 0.34)');
  grad.addColorStop(1, 'rgba(95, 211, 196, 0.01)');
  ctx.beginPath();
  ctx.moveTo(xFor(0), bottom);
  data.forEach((d, i) => ctx.lineTo(xFor(i), yFor(d.speed)));
  ctx.lineTo(xFor(data.length - 1), bottom);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  data.forEach((d, i) => (i === 0 ? ctx.moveTo(xFor(i), yFor(d.speed)) : ctx.lineTo(xFor(i), yFor(d.speed))));
  ctx.strokeStyle = '#69dbcb';
  ctx.lineWidth = 1.5 * dpr;
  ctx.stroke();

  const lastX = xFor(data.length - 1);
  const lastY = yFor(data[data.length - 1].speed);
  ctx.beginPath();
  ctx.arc(lastX, lastY, 2.6 * dpr, 0, Math.PI * 2);
  ctx.fillStyle = '#d9fff8';
  ctx.fill();

  ctx.fillStyle = 'rgba(190, 215, 225, 0.45)';
  ctx.font = `${9 * dpr}px "Times New Roman"`;
  ctx.fillText('0 s', left, h - 2);
  ctx.fillText('120 s', right - 26 * dpr, h - 2);
}

function exportCsv() {
  const rows = [['time_s', 'avg_speed_kmh', 'flow_vph', 'delay_s', 'queue_m', 'ramp_queue_m', 'active', 'density_vpkpl']];
  for (const r of engine.history) {
    rows.push([r.t, r.speed.toFixed(2), r.flow, r.delay.toFixed(2), r.queue, r.rampQueue, r.active, r.density.toFixed(2)]);
  }
  const csv = '\ufeff' + rows.map((r) => r.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `jiantang_sim_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function resetSimulation() {
  engine.reset();
  applyDemand();
  warmup(120);
  accumulator = 0;
  updateMetrics();
}

// 事件绑定
$('playBtn').addEventListener('click', () => setRunning(!running));
$('resetBtn').addEventListener('click', resetSimulation);
$('exportBtn').addEventListener('click', exportCsv);

document.querySelectorAll('#speedGroup button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#speedGroup button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    speedMultiplier = Number(btn.dataset.speed);
  });
});

document.querySelectorAll('#viewGroup button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#viewGroup button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    scene.setView(btn.dataset.view);
  });
});

document.querySelectorAll('#scenarioGroup button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#scenarioGroup button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const preset = btn.dataset.scenario;
    if (preset === 'base') {
      demandFactor = 1;
      rampDemand = 1100;
    } else if (preset === 'peak') {
      demandFactor = 1.12;
      rampDemand = 1250;
    } else {
      demandFactor = 1.28;
      rampDemand = 1400;
    }
    $('demandRange').value = String(demandFactor);
    $('rampRange').value = String(rampDemand);
    applyDemand();
  });
});

$('demandRange').addEventListener('input', (e) => {
  demandFactor = Number(e.target.value);
  applyDemand();
  document.querySelectorAll('#scenarioGroup button').forEach((b) => b.classList.remove('active'));
});

$('rampRange').addEventListener('input', (e) => {
  rampDemand = Number(e.target.value);
  applyDemand();
  document.querySelectorAll('#scenarioGroup button').forEach((b) => b.classList.remove('active'));
});

$('laneToggle').addEventListener('change', (e) => engine.setConfig({ laneChangeEnabled: e.target.checked }));
$('yieldToggle').addEventListener('change', (e) => engine.setConfig({ mergeYieldEnabled: e.target.checked }));
$('labelToggle').addEventListener('change', (e) => scene.setLabelsVisible(e.target.checked));

window.addEventListener('resize', () => scene.resize());

function loop(now) {
  const realDt = Math.min(0.06, (now - lastFrame) / 1000);
  lastFrame = now;
  fpsAcc += realDt;
  fpsFrames += 1;
  if (fpsAcc >= 0.5) {
    $('fpsValue').textContent = `${Math.round(fpsFrames / fpsAcc)} FPS`;
    fpsAcc = 0;
    fpsFrames = 0;
  }

  if (running) {
    accumulator += realDt * speedMultiplier;
    let steps = 0;
    while (accumulator >= engine.dt && steps < 40) {
      engine.step();
      accumulator -= engine.dt;
      steps += 1;
    }
  }

  scene.updateVehicles(engine.getRenderVehicles());
  scene.render();

  if (now - lastMetricUpdate > 350) {
    updateMetrics();
    lastMetricUpdate = now;
  }
  requestAnimationFrame(loop);
}

applyDemand();
warmup(180);
setRunning(true);
const params = new URLSearchParams(window.location.search);
const initialView = params.get('view');
if (initialView) scene.setView(initialView);
if (params.get('paused') === '1') setRunning(false);
updateMetrics();
requestAnimationFrame(loop);
setTimeout(() => $('loading').classList.add('hidden'), 450);
