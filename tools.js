/* ImageForge — direct manipulation: crop handles, text, brush, shapes. */
(function (G) {
  'use strict';
  const { S, outSize, oriented } = G.Core;
  const $ = G.$, clamp = G.clamp;

  const T = G.Tools = {};
  let cropState = null;   // {origCrop, box:{x,y,w,h} in doc px of oriented image}
  let drag = null;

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
    const c = { x: Math.round(b.x), y: Math.round(b.y), w: Math.max(8, Math.round(b.w)), h: Math.max(8, Math.round(b.h)) };
    S.crop = c;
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
      ev.preventDefault();
      ev.stopPropagation();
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
          const o2 = oriented();
          let ar = o2.w / o2.h;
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
      } else if (a.type === 'stroke') {
        for (const q of a.pts) if (Math.hypot(q[0] - p.x, q[1] - p.y) < Math.max(12, a.width)) return a;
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

      if (panel === 'draw') {
        const a = G.Core.addAnn({
          type: 'stroke', pts: [[p.x, p.y]], color: G.UI.color,
          width: Math.max(1, G.UI.brush * (outSize().w / 1000) * 1.4), erase: G.UI.erase
        });
        drag = { mode: 'stroke', id: a.id, last: p };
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

      // selecting/moving anything in other panels
      const hit = hitTest(p);
      if (hit) { S.selId = hit.id; G.Render.preview(); }
    });

    cv.addEventListener('pointermove', (ev) => {
      if (!drag || !S.img) return;
      const p = toDoc(ev);
      const a = S.ann.find(x => x.id === drag.id);
      if (drag.mode === 'stroke' && a) {
        const last = drag.last;
        if (Math.hypot(p.x - last.x, p.y - last.y) > Math.max(1.5, a.width * 0.25)) {
          a.pts.push([p.x, p.y]);
          drag.last = p;
          G.Render.preview();
        }
      } else if (drag.mode === 'shape' && a) {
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
      if (drag && (drag.mode === 'stroke' || drag.mode === 'shape' || drag.mode === 'moveAnn' || drag.mode === 'moveShape')) {
        G.Core.push();
      }
      drag = null;
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
  }

  function syncTextInput(a) {
    const inp = document.getElementById('txtInput');
    if (inp && a) inp.value = a.text;
  }

  window.addEventListener('resize', () => { T.refreshCrop(); G.Render.preview(); });
  window.addEventListener('orientationchange', () => setTimeout(() => { T.refreshCrop(); G.Render.preview(); }, 250));

  T.bindCanvas = bindCanvas;
  T.hitTest = hitTest;
})(window);
