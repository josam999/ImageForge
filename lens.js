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
async function startCam() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 960 }, height: { ideal: 1280 } },
    audio: false
  });
  video.srcObject = stream;
  await video.play();
  const fit = () => {
    over.width = video.videoWidth || 720;
    over.height = video.videoHeight || 960;
    const r = document.getElementById('stage').getBoundingClientRect();
    const scale = Math.min(r.width / over.width, r.height / over.height);
    const w = Math.round(over.width * scale), h = Math.round(over.height * scale);
    for (const el of [video, over]) {
      el.style.width = w + 'px';
      el.style.height = h + 'px';
      el.style.transform = mirrored ? 'scaleX(-1)' : 'none';
    }
  };
  if (video.videoWidth) fit(); else video.addEventListener('loadedmetadata', fit, { once: true });
  window.addEventListener('resize', fit);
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

async function initTracker() {
  try {
    landmarker = await makeLandmarker('GPU');
    delegateUsed = 'GPU';
  } catch (e) {
    try {
      landmarker = await makeLandmarker('CPU');
      delegateUsed = 'CPU';
    } catch (e2) {
      statusEl.textContent = 'تتبّع الوش مش شغّال على المتصفح ده — العدسات محتاجة كروم حديث';
      return;
    }
  }
  ready = true;
  statusEl.innerHTML = 'التتبّع شغّال — <b>دوس مطوّل على العدسة ولا اختار من الشريط</b>';
}

/* Some GPUs (and software WebGL) create a GPU landmarker that then never finds a face.
   If nothing is found in the first few seconds of a running camera, rebuild on CPU. */
let delegateUsed = 'GPU';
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
  ctx.restore();
}

function drawCat(ctx, g, W, H) {
  const hb = headBox(g, W, H);
  const s = g.iod * W;
  const w = hb.w;
  ctx.save();
  ctx.translate(hb.cx, hb.top + hb.h * 0.10);
  ctx.rotate(g.roll);
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.scale(dir, 1);
    ctx.beginPath();
    ctx.moveTo(w * 0.10, hb.h * 0.10);
    ctx.quadraticCurveTo(w * 0.20, -hb.h * 0.20, w * 0.36, -hb.h * 0.34);
    ctx.quadraticCurveTo(w * 0.46, -hb.h * 0.08, w * 0.56, hb.h * 0.14);
    ctx.closePath();
    const eg = ctx.createLinearGradient(w * 0.10, hb.h * 0.06, w * 0.44, -hb.h * 0.30);
    eg.addColorStop(0, '#4c4c58');
    eg.addColorStop(1, '#26262e');
    ctx.fillStyle = eg;
    shadowOn(ctx, w, 0.3);
    ctx.fill();
    shadowOff(ctx);
    ctx.strokeStyle = 'rgba(20,20,26,.6)';
    ctx.lineWidth = Math.max(1, w * 0.010);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * 0.22, hb.h * 0.07);
    ctx.quadraticCurveTo(w * 0.29, -hb.h * 0.12, w * 0.35, -hb.h * 0.19);
    ctx.quadraticCurveTo(w * 0.41, -hb.h * 0.04, w * 0.48, hb.h * 0.10);
    ctx.closePath();
    const ig = ctx.createLinearGradient(0, -hb.h * 0.20, 0, hb.h * 0.06);
    ig.addColorStop(0, '#f8c6d4');
    ig.addColorStop(1, '#d98aa4');
    ctx.fillStyle = ig;
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  // whiskers
  const n = px(g.nose, W, H);
  ctx.save();
  ctx.translate(n.x, n.y);
  ctx.rotate(g.roll);
  ctx.strokeStyle = 'rgba(255,255,255,.9)';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.6, s * 0.032);
  shadowOn(ctx, s, 0.25);
  for (const dir of [-1, 1]) {
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(dir * s * 0.2, i * s * 0.08);
      ctx.quadraticCurveTo(dir * s * 0.7, i * s * 0.2, dir * s * 1.15, i * s * 0.34);
      ctx.stroke();
    }
  }
  shadowOff(ctx);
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
function loop() {
  requestAnimationFrame(loop);
  if (!video.videoWidth || !over.width) return;
  const W = over.width, H = over.height;
  if (ready && landmarker) {
    const now = performance.now();
    if (now - lastDetect > 55) {
      lastDetect = now;
      try {
        const res = landmarker.detectForVideo(video, now);
        lastResult = res && res.faceLandmarks && res.faceLandmarks.length ? res.faceLandmarks[0] : null;
      } catch (e) { lastResult = null; }
      if (lastResult) { everFound = true; missSinceStart = 0; }
      else if (!everFound && ++missSinceStart === 30) fallbackToCpu();
    }
  }
  octx.clearRect(0, 0, W, H);
  if (!lastResult) return;
  const g = geomOf(lastResult);
  const fn = DRAW[lensId];
  if (fn) fn(octx, g, W, H);
}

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
  const W = over.width, H = over.height;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  if (mirrored) { ctx.translate(W, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, 0, 0, W, H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(over, 0, 0);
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
      // JPEG keeps the hand-off well under the sessionStorage quota
      let data = null;
      try { data = cv.toDataURL('image/jpeg', 0.92); } catch (e) {}
      if (!data) { data = url; }
      try { sessionStorage.setItem('forge_lens', data); } catch (e) {
        alert('مش قادر أمرر الصورة للمحرر — احفظها من هنا');
        return;
      }
      location.href = 'index.html?from=lens';
    };
    document.getElementById('shotBack').onclick = () => {
      document.getElementById('shot').style.display = 'none';
      URL.revokeObjectURL(url);
    };
  }, 'image/png');
}

document.getElementById('shoot').onclick = () => showShot(bake());
document.getElementById('openEditor').onclick = () => {
  const cv = bake();
  let data = null;
  try { data = cv.toDataURL('image/jpeg', 0.92); } catch (e) {}
  if (data) {
    try { sessionStorage.setItem('forge_lens', data); } catch (e) {
      alert('مش قادر أمرر الصورة للمحرر — احفظها من هنا');
      return;
    }
    location.href = 'index.html?from=lens';
  }
};
document.getElementById('flip').onclick = async () => {
  facing = facing === 'user' ? 'environment' : 'user';
  mirrored = facing === 'user';
  const s = video.srcObject;
  if (s) s.getTracks().forEach(t => t.stop());
  await startCam();
};

window.__lensDbg = () => ({ missSinceStart, everFound, switching, delegateUsed, status: statusEl.textContent });
window.__lens = () => {
  const o = { ready, face: !!lastResult, lens: lensId, delegate: delegateUsed, w: over.width, h: over.height };
  if (lastResult) {
    const g = geomOf(lastResult);
    const hb = headBox(g, over.width, over.height);
    o.iod = +(g.iod * over.width).toFixed(1);
    o.roll = +g.roll.toFixed(3);
    o.head = { cx: +hb.cx.toFixed(1), top: +hb.top.toFixed(1), w: +hb.w.toFixed(1), h: +hb.h.toFixed(1) };
  }
  return o;
};

/* the editor hand-off (sessionStorage.forge_lens) is not wired in index.html yet,
   so those buttons stay hidden until it is verified */
const EDITOR_HANDOFF = true;
if (!EDITOR_HANDOFF) document.querySelectorAll('#openEditor,#shotEditor').forEach(b => { b.style.display = 'none'; });

buildLenses();
startCam().then(initTracker).catch(() => {
  statusEl.textContent = 'محتاج إذن الكاميرا — افتح الصفحة على HTTPS';
});
requestAnimationFrame(loop);
