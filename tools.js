/* ImageForge — direct manipulation: crop handles, paint on layers, text, shapes. */
(function (G) {
  'use strict';
  const { S, outSize, oriented } = G.Core;
  const $ = G.$, clamp = G.clamp;
  const RAD = Math.PI / 180;

  const T = G.Tools = {};
  let cropState = null;
  let drag = null;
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

  function beginPaint(layer) {
    const cv = G.Core.layerCanvas(layer.id);
    if (!cv) return;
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
    if (!paintBase || !drag.bbox) { paintBase = null; return; }
    const cv = G.Core.layerCanvas(layer.id);
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const b = drag.bbox;
    const x = Math.max(0, Math.floor(b.x0)), y = Math.max(0, Math.floor(b.y0));
    const w = Math.min(cv.width - x, Math.ceil(b.x1 - b.x0)), h = Math.min(cv.height - y, Math.ceil(b.y1 - b.y0));
    let patch = null;
    if (w > 0 && h > 0) {
      const before = paintBase.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, h);
      const after = ctx.getImageData(x, y, w, h);
      patch = { layerId: layer.id, x, y, before, after };
    }
    paintBase = null;
    G.Core.push(patch ? [patch] : []);
  }

  function brushWidth() {
    return Math.max(1, G.UI.brush * (oriented().w / 1000) * 1.4);
  }

  function stamp(ctx, p, opts) {
    // one soft dab at an oriented-space point
    const r = brushWidth() / 2;
    const hard = opts && opts.hard;
    if (hard) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const g = ctx.createRadialGradient(p.x, p.y, r * 0.25, p.x, p.y, r);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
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
            size: G.Panels.fontSizePx(), color: G.UI.color, font: G.UI.font,
            bold: G.UI.bold, align: G.UI.align, shadow: G.UI.shadow
          });
          drag = { mode: 'moveAnn', id: a.id, start: p, orig: { x: a.x, y: a.y } };
          syncTextInput(a);
          G.Core.push();
        }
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
        const l = paintLayer(panel === 'retouch');
        if (!l) return;
        drag = { mode: 'paint', id: l.id, tool: panel === 'retouch' ? G.UI.retouch : 'brush' };
        beginPaint(l);
        const op = toOri(p);
        if ((drag.tool === 'clone' || drag.tool === 'heal') && G.UI.srcPoint) {
          G.UI.cloneOffset = { dx: G.UI.srcPoint.x - op.x, dy: G.UI.srcPoint.y - op.y };
        }
        const ctx = G.Core.layerCtx(l.id);
        if (drag.tool === 'brush' || drag.tool === 'eraser') {
          ctx.save();
          ctx.globalCompositeOperation = drag.tool === 'eraser' ? 'destination-out' : 'source-over';
          ctx.fillStyle = G.UI.color;
          ctx.globalAlpha = G.UI.opacity == null ? 1 : G.UI.opacity;
          stamp(ctx, op, { hard: true });
          ctx.restore();
          growBBox(op, brushWidth());
        } else {
          if (!G.UI.cloneOffset && (drag.tool === 'clone' || drag.tool === 'heal')) {
            G.Core.toast('دوس "حدد المصدر" الأول وبعدين دوس على مكان المصدر');
          } else {
            pixelOp(l, op, drag.tool);
            growBBox(op, brushWidth());
          }
        }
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
      if (!drag || !S.img) return;
      const p = toDoc(ev);
      if (drag.mode === 'paint') {
        const l = S.layers.find(x => x.id === drag.id);
        if (!l) return;
        const op = toOri(p);
        if ((drag.tool === 'clone' || drag.tool === 'heal') && G.UI.srcPoint) {
          G.UI.cloneOffset = { dx: G.UI.srcPoint.x - op.x, dy: G.UI.srcPoint.y - op.y };
        }
        const ctx = G.Core.layerCtx(l.id);
        if (drag.tool === 'brush' || drag.tool === 'eraser') {
          ctx.save();
          ctx.globalCompositeOperation = drag.tool === 'eraser' ? 'destination-out' : 'source-over';
          ctx.fillStyle = G.UI.color;
          ctx.globalAlpha = G.UI.opacity == null ? 1 : G.UI.opacity;
          stamp(ctx, op, { hard: true });
          ctx.restore();
        } else {
          pixelOp(l, op, drag.tool);
        }
        growBBox(op, brushWidth());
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

    const end = () => {
      if (!drag) return;
      if (drag.mode === 'paint') {
        const l = S.layers.find(x => x.id === drag.id);
        if (l) endPaint(l);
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
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pts.size === 2) {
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

  T.bindCanvas = bindCanvas;
  const _bindCanvas = bindCanvas;
  T.bindAll = function () { _bindCanvas(); bindZoom(); };
  T.hitTest = hitTest;
})(window);
