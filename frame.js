/* ImageForge — the object frame: long-press anything on the canvas and a frame
   appears with corner handles to scale, a handle to rotate, drag inside to move,
   plus duplicate and delete. Works on text, shapes, image layers and the photo. */
(function (G) {
  'use strict';
  const { S, outSize, oriented } = G.Core;
  const clamp = G.clamp;
  const RAD = Math.PI / 180;

  const view = () => document.getElementById('view');
  const wrap = () => document.getElementById('canvasWrap');

  let el = null;          // the frame DOM
  let longPress = null;   // pending long-press timer
  let gest = null;        // active gesture
  let startPt = null;

  /* ---------- geometry ---------- */
  function viewRect() { return view().getBoundingClientRect(); }
  function scaleOf() {
    const r = viewRect(), o = outSize();
    return { sx: r.width / o.w, sy: r.height / o.h, r };
  }
  function oriToDoc(p) {
    const o = outSize(), or = oriented(), c = S.crop;
    let x = p.x, y = p.y;
    if (S.flipH) x = or.w - x;
    if (S.flipV) y = or.h - y;
    x -= c.x + c.w / 2; y -= c.y + c.h / 2;
    const k = G.Render.coverFactor(S.angle, c.w, c.h);
    x *= (o.w / c.w) * k; y *= (o.h / c.h) * k;
    const a = S.angle * RAD;
    const rx = x * Math.cos(a) - y * Math.sin(a);
    const ry = x * Math.sin(a) + y * Math.cos(a);
    return { x: rx + o.w / 2, y: ry + o.h / 2 };
  }
  function docToOri(p) { return G.Tools.toOri(p); }

  function annRect(a) {
    const b = G.Core.annBBox(a);
    return { x: b.x, y: b.y, w: b.w, h: b.h, rot: b.rot || 0, space: 'doc' };
  }
  function layerRect(l) {
    const o = oriented();
    const tf = l.tf || { x: 0, y: 0, s: 1, rot: 0 };
    const pts = [[0, 0], [o.w, 0], [o.w, o.h], [0, o.h]].map(([x, y]) => {
      const cx = o.w / 2, cy = o.h / 2;
      const dx = (x - cx) * tf.s, dy = (y - cy) * tf.s;
      const r = tf.rot * RAD;
      const ox = dx * Math.cos(r) - dy * Math.sin(r) + cx + tf.x;
      const oy = dx * Math.sin(r) + dy * Math.cos(r) + cy + tf.y;
      return oriToDoc({ x: ox, y: oy });
    });
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), rot: 0, space: 'doc' };
  }
  function baseRect() {
    const c = S.crop;
    const pts = [[c.x, c.y], [c.x + c.w, c.y], [c.x + c.w, c.y + c.h], [c.x, c.y + c.h]].map(([x, y]) => oriToDoc({ x, y }));
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), rot: 0, space: 'doc' };
  }

  function targetRect() {
    const f = S.frame;
    if (!f) return null;
    if (f.kind === 'ann') {
      const a = S.ann.find(x => x.id === f.id);
      return a ? annRect(a) : null;
    }
    if (f.kind === 'layer') {
      const l = S.layers.find(x => x.id === f.id);
      return l ? layerRect(l) : null;
    }
    if (f.kind === 'base') return baseRect();
    return null;
  }

  /* ---------- picking ---------- */
  function annAt(p) {
    const hit = G.Tools.hitTest(p);
    return hit && hit.type !== 'stroke' ? hit : null;
  }
  function layerAt(p) {
    const o = oriented();
    const q = docToOri(p);
    for (let i = S.layers.length - 1; i >= 0; i--) {
      const l = S.layers[i];
      if (l.kind === 'base' || !l.visible) continue;
      const cv = G.Core.layerCanvas(l.id);
      if (!cv) continue;
      const tf = l.tf || { x: 0, y: 0, s: 1, rot: 0 };
      const cx = o.w / 2 + tf.x, cy = o.h / 2 + tf.y;
      const r = -tf.rot * RAD;
      const dx = q.x - cx, dy = q.y - cy;
      const lx = (dx * Math.cos(r) - dy * Math.sin(r)) / tf.s + o.w / 2;
      const ly = (dx * Math.sin(r) + dy * Math.cos(r)) / tf.s + o.h / 2;
      if (lx < 0 || ly < 0 || lx >= cv.width || ly >= cv.height) continue;
      try {
        const d = cv.getContext('2d', { willReadFrequently: true }).getImageData(Math.floor(lx), Math.floor(ly), 1, 1).data;
        if (d[3] > 24) return l;
      } catch (e) { return l; }
    }
    return null;
  }
  function pick(p) {
    const a = annAt(p);
    if (a) return { kind: 'ann', id: a.id };
    const l = layerAt(p);
    if (l) return { kind: 'layer', id: l.id };
    return { kind: 'base' };
  }

  /* ---------- frame DOM ---------- */
  function build() {
    if (el) return el;
    el = document.createElement('div');
    el.id = 'objFrame';
    el.hidden = true;
    el.innerHTML = `
      <div class="of-box"></div>
      <div class="of-move" data-h="move"></div>
      <div class="of-h nw" data-h="nw"></div>
      <div class="of-h ne" data-h="ne"></div>
      <div class="of-h sw" data-h="sw"></div>
      <div class="of-h se" data-h="se"></div>
      <div class="of-rot" data-h="rot"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/></svg></div>
      <div class="of-bar">
        <button data-act="dup" title="تكرار">⧉</button>
        <button data-act="del" title="امسح">🗑</button>
      </div>`;
    wrap().appendChild(el);

    el.addEventListener('click', (ev) => {
      const act = ev.target.closest('[data-act]');
      if (act) { ev.preventDefault(); doAction(act.dataset.act); }
    });
    el.addEventListener('pointerdown', (ev) => {
      const h = ev.target.closest('[data-h]');
      if (ev.target.closest('[data-act]')) return;
      if (!h) return;
      ev.preventDefault();
      ev.stopPropagation();
      startGesture(h.dataset.h, ev);
    });
    return el;
  }

  function refresh() {
    if (!S.frame) { if (el) el.hidden = true; return; }
    const b = targetRect();
    if (!b) { S.frame = null; if (el) el.hidden = true; return; }
    build();
    const { sx, sy, r } = scaleOf();
    const wr = wrap().getBoundingClientRect();
    const pad = 12;   // keeps the handles off the object itself
    const rl = r.left - wr.left, rt = r.top - wr.top;
    let left = rl + b.x * sx - pad;
    let top = rt + b.y * sy - pad;
    let w = Math.max(24, b.w * sx) + pad * 2;
    let h = Math.max(24, b.h * sy) + pad * 2;
    // keep every handle inside the picture so a thumb can always reach it
    if (left < rl) { w -= (rl - left); left = rl; }
    if (top < rt) { h -= (rt - top); top = rt; }
    if (left + w > rl + r.width) w = rl + r.width - left;
    if (top + h > rt + r.height) h = rt + r.height - top;
    el.hidden = false;
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    el.style.transform = b.rot ? 'rotate(' + b.rot + 'deg)' : '';
  }

  /* ---------- gestures ---------- */
  function centreDoc(b) { return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; }

  function startGesture(kind, ev) {
    const b = targetRect();
    if (!b) return;
    const { sx, sy, r } = scaleOf();
    const p = { x: (ev.clientX - r.left) / sx, y: (ev.clientY - r.top) / sy };
    const c = centreDoc(b);
    const f = S.frame;
    const obj = f.kind === 'ann' ? S.ann.find(x => x.id === f.id)
      : f.kind === 'layer' ? S.layers.find(x => x.id === f.id) : null;
    gest = {
      kind, p0: p, c0: c, box: b,
      d0: Math.max(8, Math.hypot(p.x - c.x, p.y - c.y)),
      a0: Math.atan2(p.y - c.y, p.x - c.x),
      snap: f.kind === 'ann' ? { size: obj.size, x1: obj.x1, y1: obj.y1, x2: obj.x2, y2: obj.y2, x: obj.x, y: obj.y, rot: obj.rot || 0 }
        : f.kind === 'layer' ? { tf: Object.assign({}, obj.tf || { x: 0, y: 0, s: 1, rot: 0 }) }
          : { crop: Object.assign({}, S.crop), angle: S.angle }
    };
    try { el.setPointerCapture(ev.pointerId); } catch (e) {}
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  }

  function onMove(ev) {
    if (!gest) return;
    const { sx, sy, r } = scaleOf();
    const p = { x: (ev.clientX - r.left) / sx, y: (ev.clientY - r.top) / sy };
    const f = S.frame;
    const ann = f.kind === 'ann' ? S.ann.find(x => x.id === f.id) : null;
    const lay = f.kind === 'layer' ? S.layers.find(x => x.id === f.id) : null;

    if (gest.kind === 'move') {
      const dx = p.x - gest.p0.x, dy = p.y - gest.p0.y;
      if (ann) {
        if (ann.type === 'text') { ann.x = gest.snap.x + dx; ann.y = gest.snap.y + dy; }
        else { ann.x1 = gest.snap.x1 + dx; ann.y1 = gest.snap.y1 + dy; ann.x2 = gest.snap.x2 + dx; ann.y2 = gest.snap.y2 + dy; }
      } else if (lay) {
        const a = docToOri(gest.p0), b = docToOri(p);
        const tf = lay.tf || (lay.tf = { x: 0, y: 0, s: 1, rot: 0 });
        tf.x = gest.snap.tf.x + (b.x - a.x);
        tf.y = gest.snap.tf.y + (b.y - a.y);
      } else {
        const a = docToOri(gest.p0), b = docToOri(p);
        const c = gest.snap.crop, o = oriented();
        S.crop = {
          x: clamp(c.x + (b.x - a.x), 0, o.w - c.w),
          y: clamp(c.y + (b.y - a.y), 0, o.h - c.h),
          w: c.w, h: c.h
        };
      }
    } else if (gest.kind === 'rot') {
      const c = centreDoc(gest.box);
      const a = Math.atan2(p.y - c.y, p.x - c.x);
      let deg = (a - gest.a0) / RAD;
      if (ann) ann.rot = gest.snap.rot + deg;
      else if (lay) { const tf = lay.tf || (lay.tf = { x: 0, y: 0, s: 1, rot: 0 }); tf.rot = gest.snap.tf.rot + deg; }
      else S.angle = clamp(gest.snap.angle + deg, -45, 45);
    } else {
      const c = centreDoc(gest.box);
      const d = Math.max(8, Math.hypot(p.x - c.x, p.y - c.y));
      const diag = Math.max(60, Math.hypot(gest.box.w, gest.box.h));
      const fct = clamp(1 + (d - gest.d0) / diag, 0.15, 6);
      if (ann) {
        if (ann.type === 'text') {
          ann.size = clamp(gest.snap.size * fct, 6, 400);
        } else {
          const bb = G.Core.annBBox(ann);
          const nw = clamp(bb.w * fct, 4, 8000), nh = clamp(bb.h * fct, 4, 8000);
          const cx = bb.cx, cy = bb.cy;
          const sx2 = nw / Math.max(1, bb.w), sy2 = nh / Math.max(1, bb.h);
          ann.x1 = cx + (gest.snap.x1 - cx) * sx2;
          ann.x2 = cx + (gest.snap.x2 - cx) * sx2;
          ann.y1 = cy + (gest.snap.y1 - cy) * sy2;
          ann.y2 = cy + (gest.snap.y2 - cy) * sy2;
        }
      } else if (lay) {
        const tf = lay.tf || (lay.tf = { x: 0, y: 0, s: 1, rot: 0 });
        tf.s = clamp(gest.snap.tf.s * fct, 0.1, 8);
      } else {
        const c0 = gest.snap.crop, o = oriented();
        // for the photo the frame is the visible crop: a bigger frame shows more of it
        const nw = clamp(c0.w * fct, 40, o.w), nh = clamp(c0.h * fct, 40, o.h);
        S.crop = {
          x: clamp(c0.x + (c0.w - nw) / 2, 0, o.w - nw),
          y: clamp(c0.y + (c0.h - nh) / 2, 0, o.h - nh),
          w: nw, h: nh
        };
      }
    }
    refresh();
    G.Render.preview();
    ev.preventDefault();
  }

  function onUp() {
    if (!gest) return;
    gest = null;
    G.Core.push();
    refresh();
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    el.removeEventListener('pointercancel', onUp);
  }

  /* ---------- duplicate / delete ---------- */
  function doAction(act) {
    const f = S.frame;
    if (!f) return;
    if (f.kind === 'ann') {
      const a = S.ann.find(x => x.id === f.id);
      if (!a) return;
      if (act === 'del') {
        G.Core.removeAnn(a.id);
        S.frame = null;
        G.Core.push(); G.Render.preview(); refresh();
        return;
      }
      const copy = JSON.parse(JSON.stringify(a));
      copy.id = G.Core.uid('a');
      if (copy.type === 'text') { copy.x += 26; copy.y += 26; }
      else { copy.x1 += 26; copy.x2 += 26; copy.y1 += 26; copy.y2 += 26; }
      S.ann.push(copy);
      S.frame = { kind: 'ann', id: copy.id };
      G.Core.push(); G.Render.preview(); refresh();
      return;
    }
    if (f.kind === 'layer') {
      const l = S.layers.find(x => x.id === f.id);
      if (!l) return;
      if (act === 'del') {
        if (S.layers.length <= 1) { G.Core.toast('مش ممكن تمسح الطبقة الوحيدة'); return; }
        G.Core.deleteLayer(l.id);
        S.frame = null;
        G.Core.push(); G.Render.preview(); refresh();
        return;
      }
      const src = G.Core.layerCanvas(l.id);
      const nl = G.Core.addLayer(l.name + ' نسخة');
      if (src) G.Core.layerCtx(nl.id).drawImage(src, 0, 0);
      nl.tf = Object.assign({ x: 0, y: 0, s: 1, rot: 0 }, l.tf || {});
      nl.tf.x += 40; nl.tf.y += 40;
      S.frame = { kind: 'layer', id: nl.id };
      G.Core.push(); G.Render.preview(); refresh();
      return;
    }
    if (f.kind === 'base') {
      if (act === 'del') { G.Core.toast('الصورة الأصلية مش بتتمسح — امسح الطبقات اللي فوقها'); return; }
      const raster = G.Core.rasterizeBase();
      const src = G.Core.layerCanvas(raster.id);
      const nl = G.Core.addLayer('نسخة من الصورة');
      if (src) G.Core.layerCtx(nl.id).drawImage(src, 0, 0);
      S.frame = { kind: 'layer', id: nl.id };
      G.Core.push(); G.Render.preview(); refresh();
    }
  }

  function dismiss() {
    if (longPress) { clearTimeout(longPress.t); longPress = null; }
    if (!S.frame) return;
    S.frame = null;
    if (el) el.hidden = true;
    G.Render.preview();
  }
  G.Frame = { refresh, dismiss, pick };

  /* ---------- long press ---------- */
  function bind() {
    const cv = view();
    if (cv.dataset.lp) return;
    cv.dataset.lp = '1';

    cv.addEventListener('pointerdown', (ev) => {
      if (!S.img) return;
      if (G.UI.panel === 'crop') return;
      startPt = { x: ev.clientX, y: ev.clientY };
      if (longPress) clearTimeout(longPress.t);
      longPress = {
        x: ev.clientX, y: ev.clientY,
        t: setTimeout(() => {
          const r = viewRect(), o = outSize();
          const p = { x: (longPress.x - r.left) / (r.width / o.w), y: (longPress.y - r.top) / (r.height / o.h) };
          const target = pick(p);
          longPress = null;
          if (G.Tools.cancelDrag) G.Tools.cancelDrag();
          startPt = null;   // the pointerup that follows must not dismiss the frame we just opened
          S.frame = target;
          if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) {} }
          refresh();
          G.Render.preview();
        }, 430)
      };
    }, true);

    cv.addEventListener('pointermove', (ev) => {
      if (!longPress) return;
      if (Math.hypot(ev.clientX - longPress.x, ev.clientY - longPress.y) > 10) {
        clearTimeout(longPress.t);
        longPress = null;
      }
    }, true);

    const up = (ev) => {
      if (longPress) { clearTimeout(longPress.t); longPress = null; }
      // a short tap on empty canvas drops the frame
      if (S.frame && startPt && Math.hypot(ev.clientX - startPt.x, ev.clientY - startPt.y) < 10) {
        const r = viewRect(), o = outSize();
        const p = { x: (ev.clientX - r.left) / (r.width / o.w), y: (ev.clientY - r.top) / (r.height / o.h) };
        const t = pick(p);
        if (t.kind === 'base') dismiss();
      }
      startPt = null;
    };
    cv.addEventListener('pointerup', up, true);
    cv.addEventListener('pointercancel', up, true);

    window.addEventListener('resize', () => refresh());
    window.addEventListener('orientationchange', () => setTimeout(refresh, 250));
  }

  G.Frame.bind = bind;
  G.Frame.refresh = refresh;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})(window);
