/* ImageForge — direct manipulation: crop handles, paint on layers, text, shapes. */
(function (G) {
  'use strict';
  const { S, outSize, oriented } = G.Core;
  const $ = G.$, clamp = G.clamp;
  const RAD = Math.PI / 180;

  const T = G.Tools = {};
  let cropState = null;
  let drag = null;
  let activePtr = null;   // the pointer that owns the current stroke; a second finger is ignored
  let paintBase = null;     // canvas copy of the layer before the current stroke

  const view = () => document.getElementById('view');
  const wrap = () => document.getElementById('canvasWrap');

  function rectScale() {
    const cv = view();
    const r = cv.getBoundingClientRect();
    const o = outSize();
    return { r, sx: r.width / o.w, sy: r.height / o.h };
  }
  function toDoc(ev) {
    const { r, sx, sy } = rectScale();
    return { x: (ev.clientX - r.left) / sx, y: (ev.clientY - r.top) / sy };
  }
  /* document space -> oriented image space (inverse of the stage transform) */
  function toOri(p) {
    const o = outSize(), or = oriented(), c = S.crop;
    let x = p.x - o.w / 2, y = p.y - o.h / 2;
    const a = -S.angle * RAD;
    const cs = Math.cos(a), sn = Math.sin(a);
    const rx = x * cs - y * sn, ry = x * sn + y * cs;
    const sx = o.w / c.w, sy = o.h / c.h, k = G.Render.coverFactor(S.angle, c.w, c.h);
    x = rx / (sx * k) + c.x + c.w / 2;
    y = ry / (sy * k) + c.y + c.h / 2;
    if (S.flipH) x = or.w - x;
    if (S.flipV) y = or.h - y;
    return { x, y };
  }
  T.toOri = toOri;

  /* ---------------- crop ---------------- */
  T.startCrop = function () {
    if (!S.img) return;
    cropState = { origCrop: Object.assign({}, S.crop) };
    S.crop = { x: 0, y: 0, w: oriented().w, h: oriented().h };
    G.Render.preview();
    document.getElementById('cropLayer').hidden = false;
    T.refreshCrop();
    bindCrop();
  };

  T.cancelCrop = function () {
    if (cropState) { S.crop = cropState.origCrop; cropState = null; }
    document.getElementById('cropLayer').hidden = true;
    G.Render.preview();
  };

  T.commitCrop = function () {
    if (!cropState) return;
    const b = cropState.box;
    cropState = null;
    document.getElementById('cropLayer').hidden = true;
    S.crop = { x: Math.round(b.x), y: Math.round(b.y), w: Math.max(8, Math.round(b.w)), h: Math.max(8, Math.round(b.h)) };
    S.resize = null;
    G.Core.push();
    G.Render.preview();
  };

  T.stopCrop = function () {
    if (cropState) { S.crop = cropState.origCrop; cropState = null; }
    document.getElementById('cropLayer').hidden = true;
  };

  T.refreshCrop = function () {
    if (!cropState) return;
    if (!cropState.box) cropState.box = Object.assign({}, cropState.origCrop);
    const cv = view(), box = document.getElementById('cropBox'), layer = document.getElementById('cropLayer');
    const wr = wrap().getBoundingClientRect(), r = cv.getBoundingClientRect();
    layer.style.left = (r.left - wr.left) + 'px';
    layer.style.top = (r.top - wr.top) + 'px';
    layer.style.width = r.width + 'px';
    layer.style.height = r.height + 'px';
    const o = oriented();
    const sx = r.width / o.w, sy = r.height / o.h;
    const b = cropState.box;
    box.style.left = (b.x * sx) + 'px';
    box.style.top = (b.y * sy) + 'px';
    box.style.width = (b.w * sx) + 'px';
    box.style.height = (b.h * sy) + 'px';
  };

  T.rotateQuarter = function (dir) {
    if (!S.img) return;
    const o = oriented();
    G.Core.rotateCrop(dir);
    if (cropState && cropState.box) {
      const b = cropState.box;
      cropState.box = dir > 0 ? { x: o.h - (b.y + b.h), y: b.x, w: b.h, h: b.w }
        : { x: b.y, y: o.w - (b.x + b.w), w: b.h, h: b.w };
    }
    S.rot90 = (S.rot90 + (dir > 0 ? 1 : 3)) % 4;
    G.Core.rotateCanvases(dir);
    G.Render.preview();
    T.refreshCrop();
    G.Core.push();
  };

  T.applyRatio = function (ratio) {
    if (!cropState || ratio === 'free') return;
    const o = oriented();
    let ar = o.w / o.h;
    if (ratio === 'orig') ar = S.srcW / S.srcH;
    else if (ratio.includes(':')) { const [a, b] = ratio.split(':').map(Number); ar = a / b; }
    const b = cropState.box;
    let w = b.w, h = w / ar;
    if (h > o.h) { h = o.h; w = h * ar; }
    b.x = clamp(b.x, 0, o.w - w); b.y = clamp(b.y, 0, o.h - h);
    b.w = w; b.h = h;
    T.refreshCrop();
  };

  function bindCrop() {
    const box = document.getElementById('cropBox');
    const layer = document.getElementById('cropLayer');
    if (box.dataset.bound) return;
    box.dataset.bound = '1';
    box.addEventListener('pointerdown', (ev) => {
      if (!cropState) return;
      const h = ev.target.dataset && ev.target.dataset.h;
      const r = view().getBoundingClientRect();
      const o = oriented();
      const sx = r.width / o.w, sy = r.height / o.h;
      drag = {
        mode: h ? 'resize' : 'move', h: h || null,
        start: { x: (ev.clientX - r.left) / sx, y: (ev.clientY - r.top) / sy },
        box: Object.assign({}, cropState.box)
      };
      ev.preventDefault(); ev.stopPropagation();
      box.setPointerCapture(ev.pointerId);
    });
    box.addEventListener('pointermove', (ev) => {
      if (!drag || !cropState) return;
      const r = view().getBoundingClientRect();
      const o = oriented();
      const sx = r.width / o.w, sy = r.height / o.h;
      const p = { x: (ev.clientX - r.left) / sx, y: (ev.clientY - r.top) / sy };
      const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      const b = Object.assign({}, drag.box);
      if (drag.mode === 'move') {
        b.x = clamp(b.x + dx, 0, o.w - b.w);
        b.y = clamp(b.y + dy, 0, o.h - b.h);
      } else {
        const min = 24 / Math.min(sx, sy);
        const h = drag.h;
        if (h.includes('w')) { const nx = clamp(b.x + dx, 0, b.x + b.w - min); b.w += b.x - nx; b.x = nx; }
        if (h.includes('n')) { const ny = clamp(b.y + dy, 0, b.y + b.h - min); b.h += b.y - ny; b.y = ny; }
        if (h.includes('e')) b.w = clamp(b.w + dx, min, o.w - b.x);
        if (h.includes('s')) b.h = clamp(b.h + dy, min, o.h - b.y);
        if (G.UI.ratio !== 'free') {
          let ar = o.w / o.h;
          if (G.UI.ratio === 'orig') ar = S.srcW / S.srcH;
          else if (G.UI.ratio.includes(':')) { const [a, c] = G.UI.ratio.split(':').map(Number); ar = a / c; }
          if (h === 'n' || h === 's') b.w = b.h * ar; else b.h = b.w / ar;
          b.x = clamp(b.x, 0, o.w - b.w); b.y = clamp(b.y, 0, o.h - b.h);
        }
      }
      cropState.box = b;
      T.refreshCrop();
      ev.preventDefault();
    });
    const end = (ev) => { drag = null; try { box.releasePointerCapture(ev.pointerId); } catch (e) {} };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
    layer.addEventListener('pointerdown', (ev) => { if (ev.target === layer) ev.preventDefault(); });
  }

  /* ---------------- selection ---------------- */
  let selSnap = null, selPts = [], selMode = 'replace';

  function maskCanvas() { return G.Core.selCanvas(true); }
  function maskCopy() {
    const m = maskCanvas();
    const c = document.createElement('canvas');
    c.width = m.width; c.height = m.height;
    c.getContext('2d').drawImage(m, 0, 0);
    return c;
  }
  function selBegin(mode) {
    selMode = mode || G.UI.selMode || 'replace';
    selSnap = maskCopy();
    selPts = [];
  }
  function selCompose() {
    const m = maskCanvas();
    const ctx = m.getContext('2d');
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, m.width, m.height);
    if (selMode !== 'replace') ctx.drawImage(selSnap, 0, 0);
    ctx.globalCompositeOperation = selMode === 'sub' ? 'destination-out' : 'source-over';
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (G.UI.selTool === 'lasso' && selPts.length > 2) {
      ctx.beginPath();
      ctx.moveTo(selPts[0].x, selPts[0].y);
      for (let i = 1; i < selPts.length; i++) ctx.lineTo(selPts[i].x, selPts[i].y);
      ctx.closePath();
      ctx.fill();
    } else if (selPts.length >= 2) {
      const a = selPts[0], b = selPts[selPts.length - 1];
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    }
    ctx.globalCompositeOperation = 'source-over';
    G.Core.selectionActive(true);
  }

  function sampleCanvasOf() {
    const o = oriented();
    const cv = document.createElement('canvas');
    cv.width = o.w; cv.height = o.h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    G.Render.compositeOriented(ctx);
    return cv;
  }

  function wandSelect(p) {
    const src = sampleCanvasOf();
    const W = src.width, H = src.height;
    const x0 = Math.round(p.x), y0 = Math.round(p.y);
    if (x0 < 0 || y0 < 0 || x0 >= W || y0 >= H) return;
    const img = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const tol = (G.UI.tolerance == null ? 24 : G.UI.tolerance) * 1.8;
    const i0 = (y0 * W + x0) * 4;
    const r0 = img[i0], g0 = img[i0 + 1], b0 = img[i0 + 2], a0 = img[i0 + 3];
    const m = maskCanvas();
    const mctx = m.getContext('2d', { willReadFrequently: true });
    if (selMode === 'replace') mctx.clearRect(0, 0, W, H);
    const mi = mctx.getImageData(0, 0, W, H);
    const md = mi.data;
    const seen = new Uint8Array(W * H);
    const stack = [y0 * W + x0];
    const on = selMode !== 'sub';
    while (stack.length) {
      const k = stack.pop();
      if (seen[k]) continue;
      const i = k * 4;
      const d = Math.abs(img[i] - r0) + Math.abs(img[i + 1] - g0) + Math.abs(img[i + 2] - b0) + Math.abs(img[i + 3] - a0);
      if (d > tol) continue;
      seen[k] = 1;
      md[i + 3] = on ? 255 : 0;
      md[i] = md[i + 1] = md[i + 2] = 255;
      const x = k % W, y = (k - x) / W;
      if (x > 0) stack.push(k - 1);
      if (x < W - 1) stack.push(k + 1);
      if (y > 0) stack.push(k - W);
      if (y < H - 1) stack.push(k + W);
    }
    mctx.putImageData(mi, 0, 0);
    G.Core.selectionActive(true);
  }

  /* draw a dab through the selection mask so paint never lands outside it */
  function paintDab(cv, p, drawFn) {
    if (!cv) return;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const m = G.Core.hasSelection() ? G.Core.selCanvas(false) : null;
    if (!m) { drawFn(ctx); return; }
    const r = Math.ceil(brushWidth() / 2) + 3;
    const x = Math.floor(p.x - r), y = Math.floor(p.y - r), d = r * 2 + 2;
    const tmp = document.createElement('canvas');
    tmp.width = d; tmp.height = d;
    const tc = tmp.getContext('2d');
    tc.save();
    tc.translate(-x, -y);
    drawFn(tc);
    tc.restore();
    tc.globalCompositeOperation = 'destination-in';
    tc.drawImage(m, -x, -y);
    tc.globalCompositeOperation = 'source-over';
    ctx.drawImage(tmp, x, y);
  }

  /* one dab at a point on the current paint target */
  function paintAt(t, l, p) {
    if (drag.tool === 'brush' || drag.tool === 'eraser') {
      paintDab(t.cv, p, (c) => {
        c.save();
        if (t.isMask) {
          const hide = drag.tool === 'eraser' || G.UI.maskErase;
          c.globalCompositeOperation = hide ? 'destination-out' : 'source-over';
          c.fillStyle = '#fff';
        } else {
          c.globalCompositeOperation = drag.tool === 'eraser' ? 'destination-out' : 'source-over';
          c.fillStyle = G.UI.color;
        }
        c.globalAlpha = G.UI.opacity == null ? 1 : G.UI.opacity;
        stamp(c, p, { hardness: G.UI.hardness == null ? 1 : G.UI.hardness });
        c.restore();
      });
    } else {
      pixelOp(l, p, drag.tool);
    }
    growBBox(p, brushWidth());
  }

  /* one dab per step along a quadratic curve through the midpoints of the sampled
     points (midpoint technique), so a fast flick comes out as a curve, not a polygon */
  function strokeCurve(t, l, a, c, b) {
    const spacing = Math.max(1, brushWidth() * 0.22);
    const len = Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(b.x - c.x, b.y - c.y);
    const steps = Math.max(1, Math.min(900, Math.ceil(len / spacing)));
    for (let i = 1; i <= steps; i++) {
      const s = i / steps, u = 1 - s;
      paintAt(t, l, {
        x: u * u * a.x + 2 * u * s * c.x + s * s * b.x,
        y: u * u * a.y + 2 * u * s * c.y + s * s * b.y
      });
    }
  }

  function strokeTo(l, from, to) {
    const t = drag.target || paintTarget(l);
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    strokeCurve(t, l, drag.mid || from, from, mid);
    drag.mid = mid;
  }

  T.clearSelection = function () {
    G.Core.clearSelection();
    if (G.UI.panel === 'select') G.Core.selCanvas(true);
    G.Render.preview();
  };
  T.selectAll = function () { G.Core.selectAll(); G.Render.preview(); };
  T.invertSelection = function () { G.Core.invertSelection(); G.Render.preview(); };
  T.deleteSelection = function () {
    const b = G.Core.maskBBox();
    if (!b) { G.Core.toast('مفيش تحديد'); return; }
    let l = G.Core.activeLayer();
    if (!l) return;
    if (l.kind === 'base') l = G.Core.rasterizeBase();
    const cv = G.Core.layerCanvas(l.id);
    const m = G.Core.selCanvas(false);
    if (!cv || !m) return;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const before = ctx.getImageData(b.x, b.y, b.w, b.h);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(m, 0, 0);
    ctx.restore();
    const after = ctx.getImageData(b.x, b.y, b.w, b.h);
    G.Core.push([{ layerId: l.id, x: b.x, y: b.y, before, after }]);
    G.Render.preview();
  };
  /* ---- remove background: grow inwards from the photo's own border ------
     No model, no server: a colour flood fill seeded from every border pixel.
     It takes the background that is connected to the edges and leaves what is
     enclosed by an edge, which is the honest limit of doing this locally on a
     phone without shipping a segmentation model. */
  T.removeBackground = function (apply) {
    const t0 = (window.performance || Date).now();
    const src = sampleCanvasOf();
    const W = src.width, H = src.height;
    const data = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    // Grow from the border pixel by pixel: a pixel joins the background when it
    // is close to the neighbour it grew from, so soft gradients keep going and a
    // real edge stops it. The tolerance is the whole knob.
    const tol = Math.max(3, G.UI.bgTol || 8);
    const seen = new Uint8Array(W * H);
    const stack = [];
    const push = (k) => { if (!seen[k]) { seen[k] = 1; stack.push(k); } };
    const tryPush = (k, r, g, b) => {
      if (seen[k]) return;
      const i = k * 4;
      if (Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) > tol) return;
      seen[k] = 1; stack.push(k);
    };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (stack.length) {
      const k = stack.pop();
      const i = k * 4, r = data[i], g = data[i + 1], b = data[i + 2];
      const x = k % W, y = (k - x) / W;
      if (x > 0) tryPush(k - 1, r, g, b);
      if (x < W - 1) tryPush(k + 1, r, g, b);
      if (y > 0) tryPush(k - W, r, g, b);
      if (y < H - 1) tryPush(k + W, r, g, b);
    }

    const m = maskCanvas();
    const mctx = m.getContext('2d', { willReadFrequently: true });
    const img = mctx.createImageData(W, H);
    let count = 0;
    for (let k = 0; k < W * H; k++) {
      if (!seen[k]) continue;
      count++;
      const i = k * 4;
      img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = 255;
    }
    mctx.putImageData(img, 0, 0);
    G.Core.selectionActive(true);
    const pct = Math.round(count / (W * H) * 100);
    if (!apply) {
      G.Render.preview();
      return { ms: Math.round((window.performance || Date).now() - t0), pct, applied: false };
    }

    // feather the edge so the cutout does not look cut with scissors
    let maskUsed = m;
    const feather = G.UI.bgFeather == null ? 2 : G.UI.bgFeather;
    if (feather > 0) {
      const fcv = document.createElement('canvas');
      fcv.width = W; fcv.height = H;
      const fx = fcv.getContext('2d');
      if ('filter' in fx) { fx.filter = 'blur(' + feather + 'px)'; }
      fx.drawImage(m, 0, 0);
      /* the blur has nothing to read outside the canvas, so it fades the mask
         along the photo's own border too and leaves a pale ring of the old
         background there; the hard mask owns that outer ring */
      if ('filter' in fx) {
        const ring = Math.ceil(feather) + 1;
        if (W > ring * 2 && H > ring * 2) {
          fx.save();
          fx.filter = 'none';
          fx.beginPath();
          fx.rect(0, 0, W, H);
          fx.rect(ring, ring, W - ring * 2, H - ring * 2);
          fx.clip('evenodd');
          fx.drawImage(m, 0, 0);
          fx.restore();
        }
      }
      maskUsed = fcv;
    }

    let l = G.Core.activeLayer();
    if (!l) return { ms: 0, pct, applied: false };
    if (l.kind === 'base') l = G.Core.rasterizeBase();
    const cv = G.Core.layerCanvas(l.id);
    if (!cv) return { ms: 0, pct, applied: false };
    const b = G.Core.maskBBox() || { x: 0, y: 0, w: cv.width, h: cv.height };
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const before = ctx.getImageData(b.x, b.y, b.w, b.h);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(maskUsed, 0, 0);
    ctx.restore();
    const after = ctx.getImageData(b.x, b.y, b.w, b.h);
    G.Core.push([{ layerId: l.id, x: b.x, y: b.y, before, after }]);
    G.Render.preview();
    return { ms: Math.round((window.performance || Date).now() - t0), pct, applied: true };
  };

  T.cropToSelection = function () {
    const b = G.Core.maskBBox();
    if (!b) { G.Core.toast('مفيش تحديد'); return; }
    S.crop = { x: b.x, y: b.y, w: b.w, h: b.h };
    S.resize = null;
    G.Core.push();
    G.Render.preview();
    G.Core.toast('اتقص على التحديد');
  };

  /* ---------------- painting into a layer ---------------- */
  function paintLayer(destructive) {
    let l = G.Core.activeLayer();
    if (!l) return null;
    if (l.kind === 'base') {
      if (destructive) {
        l = G.Core.rasterizeBase();
        G.Core.toast('الصورة بقت طبقة قابلة للتعديل');
      } else {
        G.Core.addLayer();
        l = G.Core.activeLayer();
        G.Core.toast('الرسم بيروح على طبقة جديدة فوق الصورة');
      }
    }
    return l;
  }

  function paintTarget(l) {
    if (G.UI.maskPaint && l.mask) {
      const m = G.Core.maskFor(l.id);
      if (m) return { cv: m, isMask: true, layerId: l.id };
    }
    return { cv: G.Core.layerCanvas(l.id), isMask: false, layerId: l.id };
  }

  function beginPaint(layer) {
    G.UI.stroking = true;
    const t = paintTarget(layer);
    const cv = t.cv;
    if (!cv) return;
    drag.target = t;
    paintBase = document.createElement('canvas');
    paintBase.width = cv.width; paintBase.height = cv.height;
    paintBase.getContext('2d').drawImage(cv, 0, 0);
    drag.bbox = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  }

  function growBBox(p, pad) {
    if (!drag.bbox) return;
    const b = drag.bbox;
    b.x0 = Math.min(b.x0, p.x - pad); b.y0 = Math.min(b.y0, p.y - pad);
    b.x1 = Math.max(b.x1, p.x + pad); b.y1 = Math.max(b.y1, p.y + pad);
  }

  function endPaint(layer) {
    G.UI.stroking = false;
    if (!paintBase || !drag.bbox) { paintBase = null; G.Render.preview(); return; }
    const t = drag.target || paintTarget(layer);
    const cv = t.cv;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const b = drag.bbox;
    const x = Math.max(0, Math.floor(b.x0)), y = Math.max(0, Math.floor(b.y0));
    const w = Math.min(cv.width - x, Math.ceil(b.x1 - b.x0)), h = Math.min(cv.height - y, Math.ceil(b.y1 - b.y0));
    let patch = null;
    if (w > 0 && h > 0) {
      const before = paintBase.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, h);
      const after = ctx.getImageData(x, y, w, h);
      patch = { layerId: t.layerId, mask: !!t.isMask, x, y, before, after };
    }
    paintBase = null;
    G.Core.push(patch ? [patch] : []);
  }

  function brushWidth() {
    return Math.max(1, G.UI.brush * (oriented().w / 1000) * 1.4);
  }

  /* '#rrggbb' or '#rgb' -> 'rgba(r,g,b,a)' so a soft dab keeps the brush colour */
  function rgbaStr(col, a) {
    let h = String(col || '#ffffff').trim();
    if (h[0] === '#') h = h.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16);
    if (isNaN(n)) return 'rgba(255,255,255,' + a + ')';
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function stamp(ctx, p, opts) {
    // one dab at an oriented-space point; hardness 1 = crisp edge, 0 = fully soft
    const r = brushWidth() / 2;
    const hd = opts && opts.hardness != null ? Math.max(0, Math.min(1, opts.hardness)) : 1;
    if (hd >= 0.999) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const inner = Math.max(0.01, r * hd);
    const g = ctx.createRadialGradient(p.x, p.y, inner, p.x, p.y, r);
    g.addColorStop(0, rgbaStr(ctx.fillStyle, 1));
    g.addColorStop(1, rgbaStr(ctx.fillStyle, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  /* separable box blur over an RGBA buffer, used by the soften/sharpen brush */
  function boxBlur(data, w, h, radius) {
    const R = Math.max(1, Math.min(6, radius));
    const tmp = new Uint8ClampedArray(data.length);
    const out = new Uint8ClampedArray(data.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        let sr = 0, sg = 0, sb = 0, n = 0;
        for (let k = -R; k <= R; k++) {
          const xx = x + k;
          if (xx < 0 || xx >= w) continue;
          const j = (y * w + xx) * 4;
          sr += data[j]; sg += data[j + 1]; sb += data[j + 2]; n++;
        }
        tmp[i] = sr / n; tmp[i + 1] = sg / n; tmp[i + 2] = sb / n; tmp[i + 3] = data[i + 3];
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        let sr = 0, sg = 0, sb = 0, n = 0;
        for (let k = -R; k <= R; k++) {
          const yy = y + k;
          if (yy < 0 || yy >= h) continue;
          const j = (yy * w + x) * 4;
          sr += tmp[j]; sg += tmp[j + 1]; sb += tmp[j + 2]; n++;
        }
        out[i] = sr / n; out[i + 1] = sg / n; out[i + 2] = sb / n; out[i + 3] = tmp[i + 3];
      }
    }
    return out;
  }

  /* linear / radial gradient painted into a layer, used by the gradient tool */
  function hexA(hex, a) {
    const h = String(hex || '#ffffff').replace('#', '');
    const v = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
    const n = parseInt(v, 16) || 0;
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function applyGradient(t, a, b) {
    if (!t || !t.cv || !a || !b) return;
    const cv = t.cv;
    const ctx = cv.getContext('2d');
    if (paintBase) { ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(paintBase, 0, 0); }
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 3) return;
    const tmp = document.createElement('canvas');
    tmp.width = cv.width; tmp.height = cv.height;
    const tc = tmp.getContext('2d');
    const op = (G.UI.gradOpacity == null ? 60 : G.UI.gradOpacity) / 100;
    const g = G.UI.gradRadial
      ? tc.createRadialGradient(a.x, a.y, 0, a.x, a.y, len)
      : tc.createLinearGradient(a.x, a.y, b.x, b.y);
    g.addColorStop(0, hexA(G.UI.gradA || '#ff8a3d', op));
    g.addColorStop(1, hexA(G.UI.gradB || '#101828', op));
    tc.fillStyle = g;
    tc.fillRect(0, 0, tmp.width, tmp.height);
    if (G.Core.hasSelection()) {
      tc.globalCompositeOperation = 'destination-in';
      tc.drawImage(G.Core.selCanvas(false), 0, 0);
      tc.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(tmp, 0, 0);
  }

  /* clone / heal / dodge / burn work on pixels of the active layer */
  function pixelOp(layer, p, mode) {
    const cv = G.Core.layerCanvas(layer.id);
    if (!cv) return;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const r = Math.max(2, Math.round(brushWidth() / 2));
    const x = Math.round(p.x - r), y = Math.round(p.y - r), d = r * 2;
    if (x + d < 0 || y + d < 0 || x > cv.width || y > cv.height) return;
    const sx = clamp(x, 0, cv.width), sy = clamp(y, 0, cv.height);
    const sw = Math.min(d, cv.width - sx), sh = Math.min(d, cv.height - sy);
    if (sw <= 0 || sh <= 0) return;
    const maskCv = G.Core.hasSelection() ? G.Core.selCanvas(false) : null;
    let maskData = null;
    if (maskCv) {
      const mc = document.createElement('canvas');
      mc.width = sw; mc.height = sh;
      const mctx = mc.getContext('2d', { willReadFrequently: true });
      mctx.drawImage(maskCv, sx, sy, sw, sh, 0, 0, sw, sh);
      maskData = mctx.getImageData(0, 0, sw, sh).data;
    }

    if (mode === 'soften' || mode === 'sharpen') {
      const img = ctx.getImageData(sx, sy, sw, sh);
      const data = img.data;
      const blurred = boxBlur(data, sw, sh, Math.max(1, Math.round(r / 3)));
      const strength = (G.UI.strength || 30) / 100;
      const k = mode === 'soften' ? 2.6 : 3.2;
      for (let yy = 0; yy < sh; yy++) {
        for (let xx = 0; xx < sw; xx++) {
          const dx = (xx + sx) - p.x, dy = (yy + sy) - p.y;
          const dist = Math.sqrt(dx * dx + dy * dy) / r;
          if (dist > 1) continue;
          const i = (yy * sw + xx) * 4;
          if (maskData && maskData[i + 3] < 8) continue;
          const f = Math.min(1, (1 - dist) * strength * k);
          for (let c = 0; c < 3; c++) {
            const v = data[i + c], b = blurred[i + c];
            data[i + c] = mode === 'soften' ? v + (b - v) * f : v + (v - b) * f;
          }
        }
      }
      ctx.putImageData(img, sx, sy);
      return;
    }

    if (mode === 'dodge' || mode === 'burn') {
      const img = ctx.getImageData(sx, sy, sw, sh);
      const data = img.data;
      const strength = (G.UI.strength || 30) / 100 * 0.09;
      for (let yy = 0; yy < sh; yy++) {
        for (let xx = 0; xx < sw; xx++) {
          const dx = (xx + sx) - p.x, dy = (yy + sy) - p.y;
          const dist = Math.sqrt(dx * dx + dy * dy) / r;
          if (dist > 1) continue;
          const f = (1 - dist) * strength;
          const i = (yy * sw + xx) * 4;
          if (maskData && maskData[i + 3] < 8) continue;
          for (let c = 0; c < 3; c++) {
            const v = data[i + c];
            data[i + c] = mode === 'dodge' ? v + (255 - v) * f : v * (1 - f);
          }
        }
      }
      ctx.putImageData(img, sx, sy);
      return;
    }

    // clone / heal: copy from a source point with a soft round mask
    const off = G.UI.cloneOffset;
    if (!off) return;
    const srcX = Math.round(p.x + off.dx - r), srcY = Math.round(p.y + off.dy - r);
    const tmp = document.createElement('canvas');
    tmp.width = d; tmp.height = d;
    const tc = tmp.getContext('2d');
    tc.drawImage(cv, srcX, srcY, d, d, 0, 0, d, d);
    // soft round mask
    tc.globalCompositeOperation = 'destination-in';
    const g = tc.createRadialGradient(d / 2, d / 2, r * 0.45, d / 2, d / 2, r);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    tc.fillStyle = g;
    tc.beginPath(); tc.arc(d / 2, d / 2, r, 0, Math.PI * 2); tc.fill();
    if (mode === 'heal') {
      // colour-match the patch to the destination so the seam disappears
      try {
        const dst = ctx.getImageData(sx, sy, sw, sh);
        const patch = tc.getImageData(0, 0, d, d);
        let sr = 0, sg = 0, sb = 0, dr = 0, dg = 0, db = 0, n = 0;
        for (let i = 0; i < patch.data.length; i += 4) {
          if (patch.data[i + 3] < 8) continue;
          sr += patch.data[i]; sg += patch.data[i + 1]; sb += patch.data[i + 2];
          const j = i;
          if (j + 2 < dst.data.length) { dr += dst.data[j]; dg += dst.data[j + 1]; db += dst.data[j + 2]; }
          n++;
        }
        if (n > 0) {
          const or_ = dr / n - sr / n, og = dg / n - sg / n, ob = db / n - sb / n;
          for (let i = 0; i < patch.data.length; i += 4) {
            patch.data[i] = clamp(patch.data[i] + or_, 0, 255);
            patch.data[i + 1] = clamp(patch.data[i + 1] + og, 0, 255);
            patch.data[i + 2] = clamp(patch.data[i + 2] + ob, 0, 255);
          }
          tc.putImageData(patch, 0, 0);
        }
      } catch (e) {}
    }
    if (maskCv) {
      const tctx = tmp.getContext('2d');
      tctx.globalCompositeOperation = 'destination-in';
      tctx.drawImage(maskCv, x, y, d, d, 0, 0, d, d);
      tctx.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(tmp, x, y);
  }

  /* ---------------- annotation hit testing ---------------- */
  function hitTest(p) {
    for (let i = S.ann.length - 1; i >= 0; i--) {
      const a = S.ann[i];
      if (a.type === 'text') {
        const ctx = measureCtx();
        ctx.font = (a.bold ? '700 ' : '400 ') + a.size + 'px ' + a.font;
        const lines = String(a.text).split('\n');
        const wMax = Math.max(...lines.map(l => ctx.measureText(l).width), 10);
        const hh = lines.length * a.size * 1.25;
        const x0 = a.align === 'right' ? a.x - wMax : a.align === 'center' ? a.x - wMax / 2 : a.x;
        if (p.x >= x0 - 6 && p.x <= x0 + wMax + 6 && p.y >= a.y - 6 && p.y <= a.y + hh + 6) return a;
      } else if (a.type === 'rect' || a.type === 'ellipse') {
        const x0 = Math.min(a.x1, a.x2), y0 = Math.min(a.y1, a.y2);
        const w = Math.abs(a.x2 - a.x1), h = Math.abs(a.y2 - a.y1);
        if (p.x >= x0 - 8 && p.x <= x0 + w + 8 && p.y >= y0 - 8 && p.y <= y0 + h + 8) return a;
      } else if (a.type === 'line' || a.type === 'arrow') {
        if (distToSeg(p, { x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 }) < Math.max(14, a.width)) return a;
      }
    }
    return null;
  }
  function distToSeg(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const L = dx * dx + dy * dy || 1;
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L;
    t = clamp(t, 0, 1);
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }
  let _mctx = null;
  function measureCtx() { return _mctx || (_mctx = document.createElement('canvas').getContext('2d')); }

  /* ---------------- pointer routing on the canvas ---------------- */
  function bindCanvas() {
    const cv = view();
    if (cv.dataset.bound) return;
    cv.dataset.bound = '1';

    cv.addEventListener('pointerdown', (ev) => {
      if (!S.img) return;
      const panel = G.UI.panel;
      if (panel === 'crop') return;
      if (activePtr !== null && activePtr !== ev.pointerId) return;   // a second finger must not hijack the stroke
      activePtr = ev.pointerId;
      const p = toDoc(ev);
      cv.setPointerCapture(ev.pointerId);

      if (panel === 'text') {
        const hit = hitTest(p);
        if (hit && hit.type === 'text') {
          S.selId = hit.id;
          drag = { mode: 'moveAnn', id: hit.id, start: p, orig: { x: hit.x, y: hit.y } };
          syncTextInput(hit);
        } else {
          const a = G.Core.addAnn({
            type: 'text', x: p.x, y: p.y, text: 'نص جديد',
            size: G.Panels.fontSizePx(), baseSize: G.Panels.fontSizePx(), color: G.UI.color, font: G.UI.font,
            bold: G.UI.bold, align: G.UI.align, shadow: G.UI.shadow, curve: G.UI.curve || 0
          });
          drag = { mode: 'moveAnn', id: a.id, start: p, orig: { x: a.x, y: a.y } };
          syncTextInput(a);
          G.Core.push();
        }
        G.Render.preview();
        ev.preventDefault();
        return;
      }

      if (panel === 'select') {
        const op = toOri(p);
        selBegin();
        if (G.UI.selTool === 'wand') {
          wandSelect(op);
          G.Render.preview();
          ev.preventDefault();
          return;
        }
        selPts = [op];
        drag = { mode: 'select' };
        G.Render.preview();
        ev.preventDefault();
        return;
      }

      if (panel === 'draw' || panel === 'retouch') {
        if (panel === 'retouch' && G.UI.pendingSource) {
          G.UI.srcPoint = toOri(p);
          G.UI.pendingSource = false;
          G.Core.toast('المصدر اتحدد — دوس وارسم');
          if (G.Panels.refreshRetouch) G.Panels.refreshRetouch();
          ev.preventDefault();
          return;
        }
        const erase = panel === 'draw' && G.UI.erase;
        const l = paintLayer(panel === 'retouch' || erase);
        if (!l) return;
        drag = { mode: 'paint', id: l.id, tool: panel === 'retouch' ? G.UI.retouch : (erase ? 'eraser' : 'brush') };
        beginPaint(l);
        const op = toOri(p);
        if ((drag.tool === 'clone' || drag.tool === 'heal') && G.UI.srcPoint) {
          G.UI.cloneOffset = { dx: G.UI.srcPoint.x - op.x, dy: G.UI.srcPoint.y - op.y };
        }
        drag.last = { x: op.x - 0.01, y: op.y };
        drag.mid = { x: drag.last.x, y: drag.last.y };
        drag.pending = true;   // the first dab waits: a long press turns into the frame instead
        if (!G.UI.cloneOffset && (drag.tool === 'clone' || drag.tool === 'heal')) {
          G.Core.toast('دوس "حدد المصدر" الأول وبعدين دوس على مكان المصدر');
        }
        G.Render.preview();
        ev.preventDefault();
        return;
      }

      if (panel === 'gradient') {
        const l = paintLayer(false);
        if (!l) return;
        drag = { mode: 'gradient', id: l.id, start: toOri(p), end: toOri(p) };
        beginPaint(l);
        G.Render.preview();
        ev.preventDefault();
        return;
      }

      if (panel === 'shapes') {
        const hit = hitTest(p);
        if (hit && hit.type !== 'stroke') {
          S.selId = hit.id;
          drag = { mode: 'moveShape', id: hit.id, start: p, orig: Object.assign({}, hit) };
        } else {
          const w = Math.max(1, G.UI.brush * (outSize().w / 1000) * 1.4);
          const a = G.Core.addAnn({
            type: G.UI.shape, x1: p.x, y1: p.y, x2: p.x, y2: p.y,
            color: G.UI.color, width: w, fill: G.UI.fill
          });
          drag = { mode: 'shape', id: a.id };
        }
        G.Render.preview();
        ev.preventDefault();
        return;
      }

      const hit = hitTest(p);
      if (hit) { S.selId = hit.id; G.Render.preview(); }
    });

    cv.addEventListener('pointermove', (ev) => {
      if (activePtr !== null && ev.pointerId !== activePtr) return;
      if (!drag || !S.img) return;
      const p = toDoc(ev);
      if (drag.mode === 'paint') {
        const l = S.layers.find(x => x.id === drag.id);
        if (!l) return;
        /* every sample the phone collected between frames, not just the latest one */
        const samples = (typeof ev.getCoalescedEvents === 'function' && ev.getCoalescedEvents().length)
          ? ev.getCoalescedEvents() : [ev];
        for (const sample of samples) {
          const op = toOri(toDoc(sample));
          if ((drag.tool === 'clone' || drag.tool === 'heal') && G.UI.srcPoint) {
            G.UI.cloneOffset = { dx: G.UI.srcPoint.x - op.x, dy: G.UI.srcPoint.y - op.y };
          }
          drag.pending = false;
          strokeTo(l, drag.last || op, op);
          drag.last = op;
        }
        G.Render.preview();
        ev.preventDefault();
        return;
      }
      if (drag.mode === 'gradient') {
        drag.end = toOri(p);
        applyGradient(drag.target, drag.start, drag.end);
        G.Render.preview();
        ev.preventDefault();
        return;
      }
      if (drag.mode === 'select') {
        const op = toOri(p);
        const last = selPts[selPts.length - 1];
        if (!last || Math.hypot(op.x - last.x, op.y - last.y) > 1.5) selPts.push(op);
        selCompose();
        G.Render.preview();
        ev.preventDefault();
        return;
      }
      const a = S.ann.find(x => x.id === drag.id);
      if (drag.mode === 'shape' && a) {
        a.x2 = p.x; a.y2 = p.y; G.Render.preview();
      } else if (drag.mode === 'moveAnn' && a) {
        a.x = drag.orig.x + (p.x - drag.start.x);
        a.y = drag.orig.y + (p.y - drag.start.y);
        G.Render.preview();
      } else if (drag.mode === 'moveShape' && a) {
        const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
        if (a.type === 'rect' || a.type === 'ellipse' || a.type === 'line' || a.type === 'arrow') {
          a.x1 = drag.orig.x1 + dx; a.y1 = drag.orig.y1 + dy;
          a.x2 = drag.orig.x2 + dx; a.y2 = drag.orig.y2 + dy;
        }
        G.Render.preview();
      }
      ev.preventDefault();
    });

    const end = (ev) => {
      if (ev && activePtr !== null && ev.pointerId !== activePtr) return;
      activePtr = null;
      if (!drag) return;
      if (drag.mode === 'paint' && drag.pending) {
        const l = S.layers.find(x => x.id === drag.id);
        if (l) {
          const from = drag.last, to = { x: drag.last.x + 0.02, y: drag.last.y };
          drag.pending = false;
          strokeTo(l, from, to);
          endPaint(l);
          G.Render.preview();
        }
        drag = null;
        return;
      }
      if (drag.mode === 'gradient') {
        const l = S.layers.find(x => x.id === drag.id);
        if (l && drag.target && drag.target.cv) {
          const len = Math.hypot(drag.end.x - drag.start.x, drag.end.y - drag.start.y);
          if (len < 3) {
            G.Core.toast('اسحب على الصورة من نقطة لنقطة');
          } else {
            applyGradient(drag.target, drag.start, drag.end);
            drag.bbox = { x0: 0, y0: 0, x1: drag.target.cv.width, y1: drag.target.cv.height };
            endPaint(l);
          }
        }
        G.Render.preview();
        drag = null;
        return;
      }
      if (drag.mode === 'select') {
        selCompose();
        const b = G.Core.maskBBox();
        if (!b) { G.Core.selectionActive(false); G.Core.toast('التحديد فاضي'); }
        selSnap = null;
        G.Render.preview();
        drag = null;
        return;
      }
      if (drag.mode === 'paint') {
        const l = S.layers.find(x => x.id === drag.id);
        if (l) {
          /* carry the curve to the last real point so the stroke reaches the finger */
          if (drag.mid && drag.last && (drag.mid.x !== drag.last.x || drag.mid.y !== drag.last.y)) {
            strokeCurve(drag.target || paintTarget(l), l, drag.mid, drag.last, drag.last);
          }
          endPaint(l);
        }
      } else if (drag.mode === 'shape' || drag.mode === 'moveAnn' || drag.mode === 'moveShape') {
        G.Core.push();
      }
      drag = null;
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
  }

  /* ---------------- pinch zoom + two-finger pan ---------------- */
  const pts = new Map();
  let pinch = null;
  function bindZoom() {
    const cv = view(), wr = wrap();
    if (cv.dataset.zoom) return;
    cv.dataset.zoom = '1';
    cv.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType !== 'touch') return;
      /* a stroke owns the gesture: a palm or a second finger must not zoom, pan or abort it */
      if (G.UI.stroking || (drag && drag.mode === 'paint')) return;
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pts.size === 2) {
        if (drag && drag.mode === 'paint') { const l = S.layers.find(x => x.id === drag.id); if (l) endPaint(l); }
        drag = null;
        activePtr = null;
        const [a, b] = [...pts.values()];
        pinch = {
          d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          zoom: S.view.zoom || 1,
          cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2,
          sx: wr.scrollLeft, sy: wr.scrollTop
        };
        drag = null;
      }
    });
    cv.addEventListener('pointermove', (ev) => {
      if (!pts.has(ev.pointerId)) return;
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const z = clamp(pinch.zoom * (d / pinch.d), 1, 8);
        S.view.zoom = z;
        G.Render.preview();
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        wr.scrollLeft = pinch.sx - (cx - pinch.cx);
        wr.scrollTop = pinch.sy - (cy - pinch.cy);
        ev.preventDefault();
      }
    });
    const drop = (ev) => {
      pts.delete(ev.pointerId);
      if (pts.size < 2) pinch = null;
    };
    cv.addEventListener('pointerup', drop);
    cv.addEventListener('pointercancel', drop);
  }

  T.setZoom = function (z) {
    S.view.zoom = clamp(z, 1, 8);
    if (S.view.zoom === 1) { S.view.x = 0; S.view.y = 0; }
    G.Render.preview();
  };

  function syncTextInput(a) {
    const inp = document.getElementById('txtInput');
    if (inp && a) inp.value = a.text;
  }

  window.addEventListener('resize', () => { T.refreshCrop(); G.Render.preview(); });
  window.addEventListener('orientationchange', () => setTimeout(() => { T.refreshCrop(); G.Render.preview(); }, 250));

  /* ---------------- drawing mode: a side rail with pen, brush, eraser, colour,
     size, undo and exit, so drawing never needs the bottom sheet ---------------- */
  const DRAW = {
    on: false,
    sizes: { brush: 12, pen: 2, eraser: 22 },
    swatches: ['#ffffff', '#000000', '#ff0033', '#ff8a3d', '#ffd400', '#37d67a',
      '#00c2ff', '#3d5aff', '#a855f7', '#ff4fa3', '#8b5a2b', '#7c7c7c']
  };
  const dbEl = (id) => document.getElementById(id);
  /* G.UI is created later by panels.js/app.js; at load time it does not exist yet */
  const ui = () => (G.UI = G.UI || {});
  const drawTool = () => ui().drawTool || 'brush';

  function paintRail() {
    const bar = dbEl('drawBar');
    if (!bar) return;
    const t = drawTool();
    bar.querySelectorAll('.db').forEach((b) => b.classList.toggle('on', b.dataset.db === t));
    const dot = dbEl('dbDot');
    if (dot) dot.style.background = ui().color || '#ff8a3d';
    const num = dbEl('dbSizeNum'), val = dbEl('dbSizeVal');
    if (num) num.textContent = Math.round(ui().brush);
    if (val) val.textContent = Math.round(ui().brush);
    const rng = dbEl('dbSizeRange');
    if (rng && +rng.value !== Math.round(ui().brush)) rng.value = Math.round(ui().brush);
    const pv = dbEl('dbSizePrev');
    if (pv) {
      const c = pv.getContext('2d');
      c.clearRect(0, 0, pv.width, pv.height);
      const d = clamp(ui().brush * (pv.width / 60), 1.5, pv.width - 4);
      c.fillStyle = t === 'eraser' ? '#8b93a7' : (ui().color || '#ff8a3d');
      c.beginPath(); c.arc(pv.width / 2, pv.height / 2, d / 2, 0, Math.PI * 2); c.fill();
    }
    const sw = dbEl('dbSw');
    if (sw) sw.querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.c || '').toLowerCase() === (ui().color || '').toLowerCase()));
  }

  T.setDrawTool = function (t) {
    ui().drawTool = t;
    if (t === 'eraser') { ui().erase = true; ui().brush = DRAW.sizes.eraser; ui().hardness = 1; ui().opacity = 1; }
    else if (t === 'pen') { ui().erase = false; ui().brush = DRAW.sizes.pen; ui().hardness = 1; ui().opacity = 1; }
    else { ui().erase = false; ui().brush = DRAW.sizes.brush; ui().hardness = 0.9; ui().opacity = 1; }
    paintRail();
    G.Render.preview();
  };

  T.setDrawSize = function (v) {
    const n = clamp(Math.round(v), 1, 60);
    DRAW.sizes[drawTool()] = n;
    ui().brush = n;
    paintRail();
  };

  T.setDrawColor = function (c) {
    ui().color = c;
    if (drawTool() === 'eraser') T.setDrawTool('brush');
    paintRail();
  };

  T.drawMode = function (on) {
    const bar = dbEl('drawBar');
    if (!bar) return;
    on = on !== false;
    if (on === DRAW.on) { paintRail(); return; }
    DRAW.on = on;
    ui().drawMode = on;
    document.body.classList.toggle('draw-mode', on);
    bar.hidden = !on;
    if (on) {
      if (G.Panels && G.Panels.close) G.Panels.close();
      /* the drawing rail replaces the panel rail: clear any panel left behind */
      const pb = document.getElementById('panelBody');
      if (pb) pb.innerHTML = '';
      document.body.classList.remove('rail-mode');
      /* a leftover selection silently clips every dab, which looks like the line landing somewhere else */
      if (G.Core.hasSelection()) {
        G.Core.clearSelection();
        if (G.Core.toast) G.Core.toast('التحديد القديم اتلغى عشان ترسم براحتك');
      }
      ui().panel = 'draw';
      ui().stroking = false;
      T.setDrawTool(drawTool());
    } else {
      ui().panel = null;
      ui().erase = false;
      if (dbEl('dbColor')) dbEl('dbColor').hidden = true;
      if (dbEl('dbSize')) dbEl('dbSize').hidden = true;
      G.Render.preview();
    }
  };

  (function wireDrawBar() {
    const bar = dbEl('drawBar');
    if (!bar) return;
    const sw = dbEl('dbSw');
    if (sw) {
      sw.innerHTML = '';
      DRAW.swatches.forEach((c) => {
        const b = document.createElement('button');
        b.style.background = c;
        b.dataset.c = c;
        b.setAttribute('aria-label', c);
        b.onclick = () => { T.setDrawColor(c); const cu = dbEl('dbCustom'); if (cu) cu.value = c; };
        sw.appendChild(b);
      });
    }
    const custom = dbEl('dbCustom');
    if (custom) custom.oninput = () => T.setDrawColor(custom.value);
    const rng = dbEl('dbSizeRange');
    if (rng) rng.oninput = () => T.setDrawSize(+rng.value);
    bar.addEventListener('click', (ev) => {
      const b = ev.target.closest('.db');
      if (!b) return;
      const k = b.dataset.db;
      const cp = dbEl('dbColor'), sp = dbEl('dbSize');
      if (k === 'pen' || k === 'brush' || k === 'eraser') {
        T.setDrawTool(k);
        if (cp) cp.hidden = true;
        if (sp) sp.hidden = true;
        return;
      }
      if (k === 'color') { if (sp) sp.hidden = true; if (cp) cp.hidden = !cp.hidden; return; }
      if (k === 'size') { if (cp) cp.hidden = true; if (sp) sp.hidden = !sp.hidden; paintRail(); return; }
      if (k === 'undo') { G.Core.undo(); return; }
      if (k === 'redo') { G.Core.redo(); return; }
      if (k === 'more') { if (G.Panels.drawPanel) G.Panels.drawPanel(); return; }
      if (k === 'done') { T.drawMode(false); return; }
    });
    paintRail();
  })();

  T.cancelDrag = function () { drag = null; paintBase = null; };
  T.getDrag = function () { return drag; };
  T.bindCanvas = bindCanvas;
  const _bindCanvas = bindCanvas;
  T.bindAll = function () { _bindCanvas(); bindZoom(); };
  T.hitTest = hitTest;
})(window);
