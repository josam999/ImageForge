/* ImageForge — العدسات: تتبّع الوش على الجهاز (MediaPipe Face Landmarker)
   كل الحساب في المتصفح، مفيش أي رفع لأي سيرفر. */
import { FaceLandmarker, FilesetResolver } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';

const video = document.getElementById('cam');
const over = document.getElementById('over');
const octx = over.getContext('2d');
const statusEl = document.getElementById('status');
const lensesEl = document.getElementById('lenses');

const LENSES = [
  { id: 'none', name: 'بدون' },
  { id: 'dog', name: 'كلب' },
  { id: 'glasses', name: 'نضارة' },
  { id: 'mask', name: 'ماسك' },
  { id: 'cat', name: 'قطة' },
  { id: 'crown', name: 'تاج' }
];
let lensId = 'dog';
let landmarker = null;
let mirrored = true;
let facing = 'user';
let lastDetect = 0;
let lastResult = null;
let ready = false;

/* ---------- camera ---------- */
let detCanvas = null, detCtx = null;
let view = { k: 1, s: 1, ox: 0, oy: 0, w: 720, h: 960 };

async function startCam() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } },
    audio: false
  });
  video.srcObject = stream;
  await video.play();
  const fit = () => {
    const vw = video.videoWidth || 720, vh = video.videoHeight || 960;
    const stage = document.getElementById('stage').getBoundingClientRect();
    const sw = stage.width || window.innerWidth, sh = stage.height || window.innerHeight;
    const k = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(sw * k), ch = Math.round(sh * k);
    if (over.width !== cw || over.height !== ch) { over.width = cw; over.height = ch; }
    // the camera fills the screen (cover): remember the crop so the art lands on the face
    const sc = Math.max(sw / vw, sh / vh);
    view = { k, s: sc, ox: (sw - vw * sc) / 2, oy: (sh - vh * sc) / 2, w: vw * sc, h: vh * sc };
    const flip = mirrored ? 'scaleX(-1)' : 'none';
    video.style.transform = flip;
    over.style.transform = flip;
    // small input for the tracker: landmarks come back normalised, so size costs accuracy nothing
    detCanvas = detCanvas || document.createElement('canvas');
    const dw = 320, dh = Math.round(dw * (vh / vw));
    if (detCanvas.width !== dw) { detCanvas.width = dw; detCanvas.height = dh; detCtx = detCanvas.getContext('2d', { willReadFrequently: true }); }
  };
  if (video.videoWidth) fit(); else video.addEventListener('loadedmetadata', fit, { once: true });
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', () => setTimeout(fit, 250));
}

/* ---------- tracking ---------- */
const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

async function makeLandmarker(delegate) {
  const fileset = await FilesetResolver.forVisionTasks(CDN + '/wasm');
  return FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFaceBlendshapes: false,
    outputFacialTransformationMatrixes: false
  });
}

/* one detection timed on the real camera frame: the delegate that answers faster wins */
async function bench(lm) {
  if (!detCtx) { detCanvas = document.createElement('canvas'); detCanvas.width = 320; detCanvas.height = 240; detCtx = detCanvas.getContext('2d', { willReadFrequently: true }); }
  const times = [];
  for (let i = 0; i < 4; i++) {
    if (video.videoWidth) detCtx.drawImage(video, 0, 0, detCanvas.width, detCanvas.height);
    const t0 = performance.now();
    try { lm.detectForVideo(detCanvas, performance.now()); } catch (e) { return Infinity; }
    times.push(performance.now() - t0);
    await new Promise(r => setTimeout(r, 20));
  }
  const warm = times.slice(1);
  return warm.reduce((a, b) => a + b, 0) / Math.max(1, warm.length);
}

async function initTracker() {
  statusEl.textContent = 'بجهّز التتبّع…';
  const tried = [];
  for (const d of ['CPU', 'GPU']) {
    try {
      const lm = await makeLandmarker(d);
      const ms = await bench(lm);
      tried.push({ delegate: d, lm, ms });
    } catch (e) { /* that delegate is not available on this browser */ }
  }
  if (!tried.length) {
    statusEl.textContent = 'تتبّع الوش مش شغّال على المتصفح ده — العدسات محتاجة كروم حديث';
    return;
  }
  // software WebGL (and some phone GPUs) are far slower than the CPU path; keep the winner
  tried.sort((a, b) => a.ms - b.ms);
  landmarker = tried[0].lm;
  delegateUsed = tried[0].delegate;
  benchMs = tried[0].ms;
  for (const t of tried.slice(1)) { try { t.lm.close(); } catch (e) {} }
  ready = true;
  detMs = benchMs;
  statusEl.innerHTML = 'التتبّع شغّال — <b>دوس مطوّل على العدسة ولا اختار من الشريط</b>';
}

/* Some GPUs (and software WebGL) create a GPU landmarker that then never finds a face.
   If nothing is found in the first few seconds of a running camera, rebuild on CPU. */
let delegateUsed = 'CPU';
let benchMs = 0;
let everFound = false;
let missSinceStart = 0;
let switching = false;

function fallbackToCpu() {
  if (switching || delegateUsed === 'CPU') return;
  switching = true;
  makeLandmarker('CPU').then((lm) => {
    const old = landmarker;
    landmarker = lm;
    delegateUsed = 'CPU';
    missSinceStart = 0;
    if (old) { try { old.close(); } catch (e) {} }
    statusEl.textContent = 'التتبّع شغّال (CPU)';
  }).catch((e) => { statusEl.textContent = 'CPU fallback failed: ' + String(e).slice(0, 80); }).finally(() => { switching = false; });
}

/* ---------- geometry from landmarks ---------- */
const idx = { forehead: 10, chin: 152, nose: 1, lEyeOuter: 33, lEyeInner: 133, rEyeInner: 362, rEyeOuter: 263, mouthUp: 13, mouthLow: 14, lCheek: 234, rCheek: 454 };
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

function geomOf(lm) {
  const P = (i) => ({ x: lm[i].x, y: lm[i].y, z: lm[i].z || 0 });
  const lOut = P(idx.lEyeOuter), lIn = P(idx.lEyeInner), rIn = P(idx.rEyeInner), rOut = P(idx.rEyeOuter);
  const lEye = { x: (lOut.x + lIn.x) / 2, y: (lOut.y + lIn.y) / 2 };
  const rEye = { x: (rOut.x + rIn.x) / 2, y: (rOut.y + rIn.y) / 2 };
  const eyeMid = { x: (lEye.x + rEye.x) / 2, y: (lEye.y + rEye.y) / 2 };
  const iod = Math.hypot(rEye.x - lEye.x, rEye.y - lEye.y) || 0.1;
  const roll = Math.atan2(rEye.y - lEye.y, rEye.x - lEye.x);
  return {
    lEye, rEye, eyeMid, iod, roll,
    nose: P(idx.nose), forehead: P(idx.forehead), chin: P(idx.chin),
    mouth: { x: (P(idx.mouthUp).x + P(idx.mouthLow).x) / 2, y: (P(idx.mouthUp).y + P(idx.mouthLow).y) / 2 },
    lCheek: P(idx.lCheek), rCheek: P(idx.rCheek),
    oval: OVAL.map(i => ({ x: lm[i].x, y: lm[i].y }))
  };
}

/* ---------- lens drawing (all in canvas pixels) ---------- */
function px(p, W, H) { return { x: p.x * W, y: p.y * H }; }

/* head box from the face oval: width at the temples, top of the skull above the hairline */
function headBox(g, W, H) {
  const pts = g.oval.map(p => px(p, W, H));
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const w = maxX - minX, h = maxY - minY;
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w, h, top: minY - h * 0.04, bot: maxY, minX, maxX };
}

function shadowOn(ctx, px, alpha) {
  ctx.shadowColor = 'rgba(0,0,0,' + (alpha || 0.35) + ')';
  ctx.shadowBlur = Math.max(4, px * 0.06);
  ctx.shadowOffsetY = Math.max(2, px * 0.02);
}
function shadowOff(ctx) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; }

function drawDog(ctx, g, W, H) {
  const hb = headBox(g, W, H);
  const s = g.iod * W;
  const w = hb.w;
  ctx.save();
  ctx.translate(hb.cx, hb.top + hb.h * 0.07);
  ctx.rotate(g.roll);
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.scale(dir, 1);
    const earPath = () => {
      ctx.beginPath();
      ctx.moveTo(w * 0.33, -hb.h * 0.04);
      ctx.bezierCurveTo(w * 0.66, -hb.h * 0.05, w * 0.90, hb.h * 0.18, w * 0.82, hb.h * 0.44);
      ctx.bezierCurveTo(w * 0.77, hb.h * 0.60, w * 0.60, hb.h * 0.58, w * 0.53, hb.h * 0.46);
      ctx.bezierCurveTo(w * 0.42, hb.h * 0.28, w * 0.36, hb.h * 0.10, w * 0.33, -hb.h * 0.04);
      ctx.closePath();
    };
    // ear body with a soft gradient and a shadow so it sits on the head
    earPath();
    const eg = ctx.createLinearGradient(w * 0.40, 0, w * 0.78, hb.h * 0.5);
    eg.addColorStop(0, '#7a5233');
    eg.addColorStop(0.55, '#63421f');
    eg.addColorStop(1, '#3f2812');
    ctx.fillStyle = eg;
    shadowOn(ctx, w, 0.32);
    ctx.fill();
    shadowOff(ctx);
    ctx.strokeStyle = 'rgba(38,24,10,.55)';
    ctx.lineWidth = Math.max(1, w * 0.010);
    ctx.stroke();
    // inner ear
    ctx.beginPath();
    ctx.moveTo(w * 0.42, hb.h * 0.03);
    ctx.bezierCurveTo(w * 0.64, hb.h * 0.04, w * 0.80, hb.h * 0.20, w * 0.74, hb.h * 0.36);
    ctx.bezierCurveTo(w * 0.70, hb.h * 0.46, w * 0.60, hb.h * 0.44, w * 0.57, hb.h * 0.34);
    ctx.bezierCurveTo(w * 0.50, hb.h * 0.22, w * 0.44, hb.h * 0.10, w * 0.42, hb.h * 0.03);
    ctx.closePath();
    const ig = ctx.createRadialGradient(w * 0.62, hb.h * 0.18, w * 0.02, w * 0.60, hb.h * 0.22, w * 0.22);
    ig.addColorStop(0, '#e8b49b');
    ig.addColorStop(1, '#b8705a');
    ctx.fillStyle = ig;
    ctx.fill();
    // fur along the ear edge and a rim light so it does not read as flat card
    ctx.strokeStyle = 'rgba(58,38,20,.45)';
    ctx.lineWidth = Math.max(1, w * 0.009);
    for (let k = 1; k <= 3; k++) {
      const t = k / 4;
      ctx.beginPath();
      ctx.moveTo(w * (0.34 + 0.12 * t), hb.h * (0.02 + 0.12 * t));
      ctx.quadraticCurveTo(w * (0.52 + 0.14 * t), hb.h * (0.10 + 0.14 * t), w * (0.62 + 0.14 * t), hb.h * (0.34 + 0.08 * t));
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(w * 0.35, -hb.h * 0.02);
    ctx.bezierCurveTo(w * 0.66, -hb.h * 0.04, w * 0.88, hb.h * 0.18, w * 0.80, hb.h * 0.42);
    ctx.strokeStyle = 'rgba(255,235,205,.20)';
    ctx.lineWidth = Math.max(1, w * 0.014);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
  // nose: rounded with a highlight
  const n = px(g.nose, W, H);
  ctx.save();
  ctx.translate(n.x, n.y);
  ctx.rotate(g.roll);
  const nr = s * 0.30, ny = s * 0.22;
  ctx.beginPath();
  ctx.ellipse(0, 0, nr, ny, 0, 0, Math.PI * 2);
  const ng = ctx.createLinearGradient(0, -ny, 0, ny);
  ng.addColorStop(0, '#3a2a20');
  ng.addColorStop(0.5, '#1d1310');
  ng.addColorStop(1, '#0f0a08');
  ctx.fillStyle = ng;
  shadowOn(ctx, s, 0.4);
  ctx.fill();
  shadowOff(ctx);
  ctx.beginPath();
  ctx.ellipse(-nr * 0.3, -ny * 0.42, nr * 0.26, ny * 0.22, -0.3, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  for (const d of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(d * nr * 0.38, ny * 0.18, nr * 0.15, ny * 0.26, d * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawCat(ctx, g, W, H) {
  const hb = headBox(g, W, H);
  const s = g.iod * W;
  const w = hb.w;
  ctx.save();
  ctx.translate(hb.cx, hb.top + hb.h * 0.10);
  ctx.rotate(g.roll);
  const earPath = () => {
    ctx.beginPath();
    ctx.moveTo(w * 0.05, hb.h * 0.17);
    ctx.quadraticCurveTo(w * 0.15, -hb.h * 0.15, w * 0.40, -hb.h * 0.37);
    ctx.quadraticCurveTo(w * 0.44, -hb.h * 0.11, w * 0.62, hb.h * 0.16);
    ctx.quadraticCurveTo(w * 0.34, hb.h * 0.28, w * 0.05, hb.h * 0.17);
    ctx.closePath();
  };
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.scale(dir, 1);
    earPath();
    const eg = ctx.createLinearGradient(w * 0.08, hb.h * 0.14, w * 0.44, -hb.h * 0.32);
    eg.addColorStop(0, '#5b5b68');
    eg.addColorStop(0.6, '#3a3a45');
    eg.addColorStop(1, '#23232b');
    ctx.fillStyle = eg;
    shadowOn(ctx, w, 0.34);
    ctx.fill();
    shadowOff(ctx);
    ctx.strokeStyle = 'rgba(16,16,22,.6)';
    ctx.lineWidth = Math.max(1, w * 0.012);
    ctx.stroke();
    // inner ear, a scaled copy so it always follows the ear outline
    ctx.save();
    ctx.translate(w * 0.33, hb.h * 0.02);
    ctx.scale(0.6, 0.6);
    ctx.translate(-w * 0.33, -hb.h * 0.02);
    earPath();
    const ig = ctx.createLinearGradient(0, -hb.h * 0.34, 0, hb.h * 0.18);
    ig.addColorStop(0, '#ffd6e0');
    ig.addColorStop(0.55, '#f4b0c2');
    ig.addColorStop(1, '#c97f96');
    ctx.fillStyle = ig;
    ctx.fill();
    ctx.restore();
    // rim light along the outer edge
    ctx.beginPath();
    ctx.moveTo(w * 0.08, hb.h * 0.14);
    ctx.quadraticCurveTo(w * 0.17, -hb.h * 0.13, w * 0.40, -hb.h * 0.35);
    ctx.strokeStyle = 'rgba(255,255,255,.20)';
    ctx.lineWidth = Math.max(1, w * 0.012);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
  // whiskers: three a side, from the muzzle, curving out and slightly down
  const m = px(g.mouth, W, H);
  ctx.save();
  ctx.translate(m.x, m.y - s * 0.06);
  ctx.rotate(g.roll);
  ctx.lineCap = 'round';
  for (const dir of [-1, 1]) {
    for (let i = -1; i <= 1; i++) {
      const y0 = i * s * 0.06, y1 = i * s * 0.17 - s * 0.10, y2 = i * s * 0.33 - s * 0.02;
      ctx.beginPath();
      ctx.moveTo(dir * s * 0.30, y0);
      ctx.quadraticCurveTo(dir * s * 0.78, y1, dir * s * 1.32, y2);
      ctx.strokeStyle = 'rgba(20,20,26,.35)';
      ctx.lineWidth = Math.max(2, s * 0.036);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.88)';
      ctx.lineWidth = Math.max(1.2, s * 0.022);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function rimPath(ctx, cx, cy, w, h) {
  // rounded lens rim, a touch flatter along the top
  const r = h * 0.46;
  ctx.beginPath();
  ctx.moveTo(cx - w / 2 + r, cy - h / 2);
  ctx.lineTo(cx + w / 2 - r, cy - h / 2);
  ctx.quadraticCurveTo(cx + w / 2, cy - h / 2, cx + w / 2, cy - h / 2 + r * 0.8);
  ctx.quadraticCurveTo(cx + w / 2, cy + h / 2, cx + w / 2 - r, cy + h / 2);
  ctx.lineTo(cx - w / 2 + r, cy + h / 2);
  ctx.quadraticCurveTo(cx - w / 2, cy + h / 2, cx - w / 2, cy + h / 2 - r * 0.8);
  ctx.quadraticCurveTo(cx - w / 2, cy - h / 2, cx - w / 2 + r, cy - h / 2);
  ctx.closePath();
}

function drawGlasses(ctx, g, W, H) {
  const s = g.iod * W;
  const c = px(g.eyeMid, W, H);
  const hb = headBox(g, W, H);
  const lensW = s * 1.02, lensH = s * 0.66, gap = s * 0.14;
  const cxL = -(lensW / 2 + gap / 2), cxR = lensW / 2 + gap / 2;
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(g.roll);
  // glass
  for (const cx of [cxL, cxR]) {
    rimPath(ctx, cx, 0, lensW, lensH);
    const lg = ctx.createLinearGradient(cx - lensW / 2, -lensH / 2, cx + lensW / 2, lensH / 2);
    lg.addColorStop(0, 'rgba(210,235,255,.34)');
    lg.addColorStop(0.45, 'rgba(120,175,240,.16)');
    lg.addColorStop(1, 'rgba(255,255,255,.08)');
    ctx.fillStyle = lg;
    ctx.fill();
  }
  // arms running back to the temples
  ctx.strokeStyle = '#171c25';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2, s * 0.062);
  const templeR = hb.maxX - c.x, templeL = hb.minX - c.x;
  ctx.beginPath();
  ctx.moveTo(cxR + lensW / 2 - s * 0.02, -lensH * 0.12);
  ctx.quadraticCurveTo(cxR + lensW / 2 + (templeR - cxR - lensW / 2) * 0.6, -lensH * 0.20, templeR, -lensH * 0.34);
  ctx.moveTo(cxL - lensW / 2 + s * 0.02, -lensH * 0.12);
  ctx.quadraticCurveTo(cxL - lensW / 2 + (templeL - cxL + lensW / 2) * 0.6, -lensH * 0.20, templeL, -lensH * 0.34);
  ctx.stroke();
  // rims
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, s * 0.070);
  ctx.strokeStyle = '#171c25';
  shadowOn(ctx, s, 0.40);
  for (const cx of [cxL, cxR]) { rimPath(ctx, cx, 0, lensW, lensH); ctx.stroke(); }
  // bridge: a small arc between the rims
  ctx.beginPath();
  ctx.moveTo(-gap / 2 - s * 0.02, -lensH * 0.16);
  ctx.quadraticCurveTo(0, -lensH * 0.30, gap / 2 + s * 0.02, -lensH * 0.16);
  ctx.stroke();
  shadowOff(ctx);
  // soft top light on the frame and a streak on the glass
  ctx.lineWidth = Math.max(1, s * 0.020);
  ctx.strokeStyle = 'rgba(255,255,255,.30)';
  for (const cx of [cxL, cxR]) {
    ctx.beginPath();
    ctx.moveTo(cx - lensW * 0.34, -lensH * 0.44);
    ctx.quadraticCurveTo(cx, -lensH * 0.52, cx + lensW * 0.34, -lensH * 0.44);
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(1.5, s * 0.045);
  ctx.strokeStyle = 'rgba(255,255,255,.22)';
  for (const cx of [cxL, cxR]) {
    ctx.beginPath();
    ctx.moveTo(cx - lensW * 0.26, lensH * 0.24);
    ctx.lineTo(cx + lensW * 0.06, -lensH * 0.26);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMask(ctx, g, W, H) {
  const s = g.iod * W;
  const hb = headBox(g, W, H);
  const n = px(g.nose, W, H);
  const chin = px(g.chin, W, H);
  const topY = n.y - hb.h * 0.16;
  const leftX = hb.cx - hb.w * 0.46;
  const rightX = hb.cx + hb.w * 0.46;
  const botY = chin.y - hb.h * 0.03;
  ctx.save();
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(leftX, topY + hb.h * 0.02);
    ctx.quadraticCurveTo(hb.cx, topY - hb.h * 0.10, rightX, topY + hb.h * 0.02);
    ctx.quadraticCurveTo(hb.maxX - hb.w * 0.02, n.y + hb.h * 0.16, hb.cx + hb.w * 0.30, botY - hb.h * 0.06);
    ctx.quadraticCurveTo(hb.cx, botY + hb.h * 0.05, hb.cx - hb.w * 0.30, botY - hb.h * 0.06);
    ctx.quadraticCurveTo(hb.minX + hb.w * 0.02, n.y + hb.h * 0.16, leftX, topY + hb.h * 0.02);
    ctx.closePath();
  };
  path();
  const mg = ctx.createLinearGradient(0, topY, 0, botY);
  mg.addColorStop(0, 'rgba(64,82,102,.92)');
  mg.addColorStop(0.35, 'rgba(34,48,64,.94)');
  mg.addColorStop(1, 'rgba(18,26,36,.95)');
  ctx.fillStyle = mg;
  shadowOn(ctx, s, 0.38);
  ctx.fill();
  shadowOff(ctx);
  ctx.save();
  path();
  ctx.clip();
  // fabric pleats that follow the cheeks
  ctx.strokeStyle = 'rgba(255,255,255,.055)';
  ctx.lineWidth = Math.max(1.5, s * 0.03);
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(n.x + i * s * 0.30, topY + hb.h * 0.02);
    ctx.quadraticCurveTo(n.x + i * s * 0.40, n.y + hb.h * 0.06, n.x + i * s * 0.26, botY);
    ctx.stroke();
  }
  // nose bridge highlight
  const ng = ctx.createRadialGradient(n.x, topY + hb.h * 0.04, s * 0.05, n.x, topY + hb.h * 0.06, s * 0.55);
  ng.addColorStop(0, 'rgba(255,255,255,.14)');
  ng.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = ng;
  ctx.beginPath();
  ctx.ellipse(n.x, topY + hb.h * 0.06, s * 0.6, hb.h * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // top band with stitching
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(leftX, topY + hb.h * 0.02);
  ctx.quadraticCurveTo(hb.cx, topY - hb.h * 0.10, rightX, topY + hb.h * 0.02);
  ctx.lineWidth = Math.max(2, hb.h * 0.045);
  ctx.strokeStyle = 'rgba(235,245,255,.30)';
  ctx.stroke();
  ctx.setLineDash([Math.max(2, s * 0.05), Math.max(2, s * 0.05)]);
  ctx.lineWidth = Math.max(1, s * 0.02);
  ctx.strokeStyle = 'rgba(255,255,255,.28)';
  ctx.beginPath();
  ctx.moveTo(leftX + hb.w * 0.03, topY + hb.h * 0.055);
  ctx.quadraticCurveTo(hb.cx, topY - hb.h * 0.055, rightX - hb.w * 0.03, topY + hb.h * 0.055);
  ctx.stroke();
  ctx.restore();
  // outer edge
  path();
  ctx.strokeStyle = 'rgba(215,232,250,.28)';
  ctx.lineWidth = Math.max(1.2, s * 0.020);
  ctx.stroke();
  ctx.restore();
}

function drawCrown(ctx, g, W, H) {
  const hb = headBox(g, W, H);
  const s = g.iod * W;
  const w = hb.w * 1.16, h = hb.w * 0.54;
  ctx.save();
  ctx.translate(hb.cx, hb.top + hb.h * 0.075);
  ctx.rotate(g.roll);
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(-w / 2, -h * 0.55);
  ctx.quadraticCurveTo(-w * 0.36, -h * 0.30, -w * 0.28, -h * 0.24);
  ctx.lineTo(-w * 0.10, -h);
  ctx.quadraticCurveTo(0, -h * 0.62, w * 0.10, -h);
  ctx.lineTo(w * 0.28, -h * 0.24);
  ctx.quadraticCurveTo(w * 0.36, -h * 0.30, w / 2, -h * 0.55);
  ctx.lineTo(w / 2, 0);
  ctx.closePath();
  const cg = ctx.createLinearGradient(0, -h, 0, 0);
  cg.addColorStop(0, '#ffe89a');
  cg.addColorStop(0.45, '#f5c84a');
  cg.addColorStop(1, '#c9901f');
  ctx.fillStyle = cg;
  shadowOn(ctx, w * 0.5, 0.4);
  ctx.fill();
  shadowOff(ctx);
  ctx.strokeStyle = 'rgba(140,96,16,.95)';
  ctx.lineWidth = Math.max(1.8, s * 0.038);
  ctx.stroke();
  // jewels
  for (const [jx, col] of [[-0.30, '#e0483c'], [0, '#3b7fd4'], [0.30, '#e0483c']]) {
    ctx.beginPath();
    ctx.arc(w * jx, -h * 0.34, Math.max(1.6, w * 0.038), 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(w * jx - w * 0.012, -h * 0.36, Math.max(0.8, w * 0.013), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fill();
  }
  // band
  ctx.beginPath();
  ctx.rect(-w / 2, -h * 0.12, w, h * 0.12);
  ctx.fillStyle = 'rgba(255,255,255,.18)';
  ctx.fill();
  ctx.restore();
}

const DRAW = { dog: drawDog, cat: drawCat, glasses: drawGlasses, mask: drawMask, crown: drawCrown };

/* ---------- loop ---------- */
let smoothLm = null, velLm = null, drawLm = null, lastFaceAt = 0, prevDetAt = 0, detMs = 0, detCount = 0, detStarted = 0;
let fps = 0, frameCount = 0, fpsT0 = performance.now();

/* one-pole smoothing: the lens follows the face without shaking on every detector wobble */
function smoothInto(prev, lm) {
  const a = 0.55;
  if (!prev || prev.length !== lm.length) return lm.map(p => ({ x: p.x, y: p.y, z: p.z || 0 }));
  for (let i = 0; i < lm.length; i++) {
    prev[i].x += (lm[i].x - prev[i].x) * a;
    prev[i].y += (lm[i].y - prev[i].y) * a;
    prev[i].z += ((lm[i].z || 0) - prev[i].z) * a;
  }
  return prev;
}

/* detection runs on its own tick so a slow frame never holds up the preview */
function detectTick() {
  if (!ready || !landmarker || document.hidden || !video.videoWidth || !detCtx) {
    setTimeout(detectTick, 120);
    return;
  }
  const now = performance.now();
  const gap = Math.max(40, detMs * 2.2);   // leave the main thread room to paint between detections
  if (now - lastDetect < gap) { setTimeout(detectTick, Math.max(4, Math.round(gap - (now - lastDetect)))); return; }
  lastDetect = now;
  detStarted = now;
  detCtx.drawImage(video, 0, 0, detCanvas.width, detCanvas.height);
  const t0 = performance.now();
  try {
    const res = landmarker.detectForVideo(detCanvas, now);
    const lm = res && res.faceLandmarks && res.faceLandmarks.length ? res.faceLandmarks[0] : null;
    if (lm) {
      const before = smoothLm;
      smoothLm = smoothInto(smoothLm, lm);
      // velocity between detections, so the lens keeps gliding while the next one is computed
      if (before && prevDetAt) {
        const dt = Math.max(8, now - prevDetAt);
        if (!velLm) velLm = smoothLm.map(() => ({ x: 0, y: 0 }));
        for (let i = 0; i < smoothLm.length; i++) {
          const vx = (smoothLm[i].x - before[i].x) / dt, vy = (smoothLm[i].y - before[i].y) / dt;
          velLm[i].x += (vx - velLm[i].x) * 0.5;
          velLm[i].y += (vy - velLm[i].y) * 0.5;
        }
      }
      prevDetAt = now;
      lastResult = smoothLm;
      lastFaceAt = now;
      everFound = true;
      missSinceStart = 0;
    } else if (now - lastFaceAt > 400) {
      lastResult = null;
      if (!everFound && ++missSinceStart === 25) fallbackToCpu();
    }
  } catch (e) { /* a bad frame is not a reason to stop tracking */ }
  detMs = detMs ? detMs * 0.7 + (performance.now() - t0) * 0.3 : (performance.now() - t0);
  detCount++;
  setTimeout(detectTick, 0);
}

function loop() {
  requestAnimationFrame(loop);
  frameCount++;
  const t = performance.now();
  if (t - fpsT0 >= 1000) { fps = +(frameCount * 1000 / (t - fpsT0)).toFixed(1); frameCount = 0; fpsT0 = t; }
  if (!video.videoWidth || !over.width) return;
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, over.width, over.height);
  if (!lastResult) return;
  const W = view.w, H = view.h;
  octx.setTransform(view.k, 0, 0, view.k, view.k * view.ox, view.k * view.oy);
  // glide forward from the last detection instead of stepping: keeps the lens on the face
  // while a slow phone is still computing the next frame (capped so it never runs away)
  let src = lastResult;
  if (velLm && smoothLm) {
    const ahead = Math.min(220, t - lastFaceAt);
    if (!drawLm) drawLm = smoothLm.map(p => ({ x: p.x, y: p.y, z: p.z || 0 }));
    for (let i = 0; i < smoothLm.length; i++) {
      drawLm[i].x = smoothLm[i].x + velLm[i].x * ahead;
      drawLm[i].y = smoothLm[i].y + velLm[i].y * ahead;
      drawLm[i].z = smoothLm[i].z;
    }
    src = drawLm;
  }
  const g = geomOf(src);
  const fn = DRAW[lensId];
  if (fn) {
    try { fn(octx, g, W, H); }
    catch (e) { window.__drawErr = String(e && e.message || e) + ' | ' + lensId; }
  }
  octx.setTransform(1, 0, 0, 1, 0, 0);
}

window.__perf = () => ({ fps, delegate: delegateUsed, benchMs: +benchMs.toFixed(1), detMs: +detMs.toFixed(1), detCount, interval: +Math.max(40, detMs * 2.2).toFixed(0), face: !!lastResult, over: [over.width, over.height] });

/* ---------- UI ---------- */
function buildLenses() {
  lensesEl.innerHTML = LENSES.map(l =>
    `<button class="lens ${l.id === lensId ? 'on' : ''}" data-l="${l.id}">${l.name}</button>`).join('');
  lensesEl.querySelectorAll('.lens').forEach(b => b.onclick = () => {
    lensId = b.dataset.l;
    lensesEl.querySelectorAll('.lens').forEach(x => x.classList.toggle('on', x === b));
  });
}

function bake() {
  const stage = document.getElementById('stage').getBoundingClientRect();
  const sw = stage.width || window.innerWidth, sh = stage.height || window.innerHeight;
  const vw = video.videoWidth || 720, vh = video.videoHeight || 960;
  const scale = Math.max(sw / vw, sh / vh);          // the same cover crop the eye sees
  const srcW = sw / scale, srcH = sh / scale;
  const sx = (vw - srcW) / 2, sy = (vh - srcH) / 2;
  const outW = Math.min(1440, Math.round(sw * 2));
  const outH = Math.round(outW * sh / sw);
  const cv = document.createElement('canvas');
  cv.width = outW; cv.height = outH;
  const ctx = cv.getContext('2d');
  if (mirrored) { ctx.translate(outW, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, sx, sy, srcW, srcH, 0, 0, outW, outH);
  ctx.drawImage(over, 0, 0, outW, outH);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return cv;
}

function showShot(cv) {
  cv.toBlob((blob) => {
    const url = URL.createObjectURL(blob);
    document.getElementById('shotImg').src = url;
    document.getElementById('shot').style.display = 'grid';
    document.getElementById('shotSave').onclick = () => {
      const a = document.createElement('a');
      a.href = url; a.download = 'imageforge-lens.png';
      document.body.appendChild(a); a.click(); a.remove();
    };
    document.getElementById('shotEditor').onclick = () => {
      // no hand-off: go to the editor and let him pick his own photo from the gallery
      location.href = 'index.html?pick=1';
    };
    document.getElementById('shotBack').onclick = () => {
      document.getElementById('shot').style.display = 'none';
      URL.revokeObjectURL(url);
    };
  }, 'image/png');
}

document.getElementById('shoot').onclick = () => showShot(bake());
document.getElementById('openEditor').onclick = () => {
  // open the editor page itself, with the gallery picker ready there.
  // nothing is captured from this screen and nothing is auto-loaded.
  location.href = 'index.html?pick=1';
};

/* fill the real visible viewport (browser bars, keyboard, rotation) */
function fitStage() {
  const st = document.getElementById('stage');
  const vv = window.visualViewport;
  const h = Math.round(vv ? vv.height : window.innerHeight);
  const w = Math.round(vv ? vv.width : window.innerWidth);
  const top = Math.round(vv ? vv.offsetTop : 0);
  const left = Math.round(vv ? vv.offsetLeft : 0);
  st.style.height = h + 'px';
  st.style.width = w + 'px';
  st.style.top = top + 'px';
  st.style.left = left + 'px';
  st.style.right = 'auto';
  st.style.bottom = 'auto';
  window.__stageFit = { h, w, top, left, vvH: vv ? Math.round(vv.height) : null, iH: window.innerHeight };
}
fitStage();
addEventListener('resize', fitStage);
addEventListener('orientationchange', () => setTimeout(fitStage, 120));
if (window.visualViewport) {
  visualViewport.addEventListener('resize', fitStage);
  visualViewport.addEventListener('scroll', fitStage);
}
document.getElementById('flip').onclick = async () => {
  facing = facing === 'user' ? 'environment' : 'user';
  mirrored = facing === 'user';
  const s = video.srcObject;
  if (s) s.getTracks().forEach(t => t.stop());
  await startCam();
};

window.__lensDbg = () => ({ missSinceStart, everFound, switching, delegateUsed, status: statusEl.textContent });
window.__lens = () => {
  const o = { ready, face: !!lastResult, lens: lensId, delegate: delegateUsed, w: Math.round(view.w), h: Math.round(view.h) };
  if (lastResult) {
    const g = geomOf(lastResult);
    const hb = headBox(g, view.w, view.h);
    o.iod = +(g.iod * view.w).toFixed(1);
    o.roll = +g.roll.toFixed(3);
    o.head = { cx: +hb.cx.toFixed(1), top: +hb.top.toFixed(1), w: +hb.w.toFixed(1), h: +hb.h.toFixed(1) };
  }
  return o;
};

/* the editor hand-off (sessionStorage.forge_lens) is not wired in index.html yet,
   so those buttons stay hidden until it is verified */
const EDITOR_HANDOFF = true;
if (!EDITOR_HANDOFF) document.querySelectorAll('#openEditor,#shotEditor').forEach(b => { b.style.display = 'none'; });

/* Say what actually stopped the camera. The old single line blamed HTTPS even when
   the page was already on HTTPS and the real cause was a refused permission or no camera. */
function camErrorText(err) {
  const name = (err && err.name) ? err.name : '';
  if (!window.isSecureContext) return 'الكاميرا محتاجة اتصال آمن — افتح الصفحة على HTTPS';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'المتصفح رفض إذن الكاميرا — اسمح بالكاميرا من إعدادات الموقع وجرّب تاني';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return 'مفيش كاميرا متاحة على الجهاز ده — افتح الصفحة على موبايل أو وصّل كاميرا';
  if (name === 'NotReadableError' || name === 'TrackStartError') return 'الكاميرا مستخدمة في تطبيق تاني — اقفله وجرّب تاني';
  if (name === 'AbortError') return 'المتصفح وقف تشغيل الكاميرا — جرّب تاني';
  return 'مش قادر أفتح الكاميرا' + (name ? ' (' + name + ')' : '');
}

buildLenses();
startCam().then(initTracker).catch((err) => {
  statusEl.textContent = camErrorText(err);
});
requestAnimationFrame(loop);
setTimeout(detectTick, 400);
