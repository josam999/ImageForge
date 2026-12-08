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

function drawDog(ctx, g, W, H) {
  const hb = headBox(g, W, H);
  const s = g.iod * W;
  const w = hb.w;
  ctx.save();
  ctx.translate(hb.cx, hb.top);
  ctx.rotate(g.roll);
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.scale(dir, 1);
    // floppy ear: sits on the top of the head, hangs down past the temple
    ctx.beginPath();
    ctx.moveTo(w * 0.40, -hb.h * 0.02);
    ctx.bezierCurveTo(w * 0.68, -hb.h * 0.02, w * 0.82, hb.h * 0.20, w * 0.74, hb.h * 0.44);
    ctx.bezierCurveTo(w * 0.69, hb.h * 0.58, w * 0.58, hb.h * 0.56, w * 0.53, hb.h * 0.44);
    ctx.bezierCurveTo(w * 0.46, hb.h * 0.28, w * 0.42, hb.h * 0.12, w * 0.40, -hb.h * 0.02);
    ctx.closePath();
    ctx.fillStyle = '#5c3d26';
    ctx.fill();
    ctx.strokeStyle = '#33210f';
    ctx.lineWidth = Math.max(1, w * 0.012);
    ctx.stroke();
    // inner ear
    ctx.beginPath();
    ctx.moveTo(w * 0.47, hb.h * 0.03);
    ctx.bezierCurveTo(w * 0.65, hb.h * 0.05, w * 0.74, hb.h * 0.20, w * 0.68, hb.h * 0.36);
    ctx.bezierCurveTo(w * 0.64, hb.h * 0.44, w * 0.58, hb.h * 0.42, w * 0.56, hb.h * 0.34);
    ctx.bezierCurveTo(w * 0.52, hb.h * 0.24, w * 0.49, hb.h * 0.12, w * 0.47, hb.h * 0.03);
    ctx.closePath();
    ctx.fillStyle = '#c98a6b';
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  // nose
  const n = px(g.nose, W, H);
  ctx.save();
  ctx.translate(n.x, n.y);
  ctx.rotate(g.roll);
  ctx.fillStyle = '#2a1c12';
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 0.30, s * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCat(ctx, g, W, H) {
  const hb = headBox(g, W, H);
  const s = g.iod * W;
  const w = hb.w;
  ctx.save();
  ctx.translate(hb.cx, hb.top + hb.h * 0.02);
  ctx.rotate(g.roll);
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.scale(dir, 1);
    ctx.beginPath();
    ctx.moveTo(w * 0.10, hb.h * 0.06);
    ctx.lineTo(w * 0.36, -hb.h * 0.34);
    ctx.lineTo(w * 0.56, hb.h * 0.10);
    ctx.closePath();
    ctx.fillStyle = '#3a3a44';
    ctx.fill();
    ctx.strokeStyle = '#22222a';
    ctx.lineWidth = Math.max(1, w * 0.012);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * 0.22, hb.h * 0.03);
    ctx.lineTo(w * 0.35, -hb.h * 0.20);
    ctx.lineTo(w * 0.48, hb.h * 0.06);
    ctx.closePath();
    ctx.fillStyle = '#f0b0c0';
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  // whiskers
  const n = px(g.nose, W, H);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.lineWidth = Math.max(1.5, s * 0.035);
  ctx.translate(n.x, n.y);
  ctx.rotate(g.roll);
  for (const dir of [-1, 1]) {
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(dir * s * 0.2, i * s * 0.08);
      ctx.quadraticCurveTo(dir * s * 0.7, i * s * 0.2, dir * s * 1.15, i * s * 0.34);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawGlasses(ctx, g, W, H) {
  const s = g.iod * W;
  const c = px(g.eyeMid, W, H);
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(g.roll);
  const lensW = s * 0.95, lensH = s * 0.72, gap = s * 0.16;
  ctx.lineWidth = Math.max(2, s * 0.075);
  ctx.strokeStyle = '#14181f';
  ctx.fillStyle = 'rgba(90,160,255,.16)';
  for (const dir of [-1, 1]) {
    const cx = dir * (lensW / 2 + gap / 2);
    ctx.beginPath();
    ctx.roundRect(cx - lensW / 2, -lensH / 2, lensW, lensH, s * 0.18);
    ctx.fill();
    ctx.stroke();
  }
  // bridge
  ctx.beginPath();
  ctx.moveTo(-gap / 2, -lensH * 0.08);
  ctx.lineTo(gap / 2, -lensH * 0.08);
  ctx.stroke();
  // temples
  ctx.beginPath();
  ctx.moveTo(-(gap / 2 + lensW), -lensH * 0.05);
  ctx.lineTo(-(gap / 2 + lensW + s * 0.45), -lensH * 0.2);
  ctx.moveTo(gap / 2 + lensW, -lensH * 0.05);
  ctx.lineTo(gap / 2 + lensW + s * 0.45, -lensH * 0.2);
  ctx.stroke();
  ctx.restore();
}

function drawMask(ctx, g, W, H) {
  const s = g.iod * W;
  ctx.save();
  ctx.beginPath();
  g.oval.forEach((p, i) => {
    const q = px(p, W, H);
    if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
  });
  ctx.closePath();
  ctx.fillStyle = 'rgba(40,120,220,.42)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.55)';
  ctx.lineWidth = Math.max(1.5, s * 0.03);
  ctx.stroke();
  // eye holes
  ctx.globalCompositeOperation = 'destination-out';
  for (const eye of [g.lEye, g.rEye]) {
    const p = px(eye, W, H);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, s * 0.34, s * 0.22, g.roll, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

function drawCrown(ctx, g, W, H) {
  const hb = headBox(g, W, H);
  const s = g.iod * W;
  const w = hb.w * 1.04, h = hb.w * 0.46;
  ctx.save();
  ctx.translate(hb.cx, hb.top + hb.h * 0.03);
  ctx.rotate(g.roll);
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(-w / 2, -h * 0.55);
  ctx.lineTo(-w * 0.28, -h * 0.22);
  ctx.lineTo(-w * 0.10, -h);
  ctx.lineTo(0, -h * 0.34);
  ctx.lineTo(w * 0.10, -h);
  ctx.lineTo(w * 0.28, -h * 0.22);
  ctx.lineTo(w / 2, -h * 0.55);
  ctx.lineTo(w / 2, 0);
  ctx.closePath();
  ctx.fillStyle = '#f2c14b';
  ctx.fill();
  ctx.strokeStyle = '#a8791b';
  ctx.lineWidth = Math.max(1.5, s * 0.035);
  ctx.stroke();
  // jewels
  ctx.fillStyle = '#e0483c';
  for (const jx of [-0.30, 0, 0.30]) {
    ctx.beginPath();
    ctx.arc(w * jx, -h * 0.42, Math.max(1.5, w * 0.035), 0, Math.PI * 2);
    ctx.fill();
  }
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
