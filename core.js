/* ImageForge — state, layers, geometry and history. */
(function (G) {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const round = Math.round;

  const S = {
    img: null,          // ImageBitmap | HTMLImageElement | HTMLCanvasElement
    srcW: 0, srcH: 0,
    rot90: 0,           // quarter turns clockwise
    flipH: false, flipV: false,
    angle: 0,           // straighten, degrees
    crop: null,         // {x,y,w,h} in oriented pixels
    resize: null,       // {w,h} or null = natural
    adj: Object.assign({}, G.Presets.ZERO),
    filterId: 'none',
    ann: [],            // vector text/shapes above every layer, in doc pixels
    selId: null,
    name: 'imageforge',
    viewScale: 1,       // preview px per doc px
    view: { zoom: 1, x: 0, y: 0 },   // pan/zoom of the canvas on screen
    tool: null,
    layers: [],         // bottom -> top: {id,name,kind,opacity,blend,visible,strokes}
    canvases: {},       // id -> canvas (pixel layers only)
    activeId: null,
    sel: null,          // {canvas, active:boolean} selection mask in oriented space
    hist: [], histI: -1
  };

  /* ---------- oriented geometry ---------- */
  function oriented() {
    const odd = S.rot90 % 2 === 1;
    return { w: odd ? S.srcH : S.srcW, h: odd ? S.srcW : S.srcH };
  }
  function outSize() {
    if (!S.img) return { w: 0, h: 0 };
    const c = S.crop || { w: oriented().w, h: oriented().h };
    const base = { w: Math.max(1, round(c.w)), h: Math.max(1, round(c.h)) };
    if (!S.resize) return base;
    return { w: Math.max(1, round(S.resize.w)), h: Math.max(1, round(S.resize.h)) };
  }

  /* ---------- crop transforms so the selection follows the picture ---------- */
  function rotateCrop(dir) {
    const o = oriented();
    if (!S.crop) return;
    const c = S.crop;
    if (dir > 0) S.crop = { x: o.h - (c.y + c.h), y: c.x, w: c.h, h: c.w };
    else S.crop = { x: c.y, y: o.w - (c.x + c.w), w: c.h, h: c.w };
  }
  function flipCrop(axis) {
    const o = oriented();
    if (!S.crop) return;
    const c = S.crop;
    if (axis === 'h') S.crop = { x: o.w - (c.x + c.w), y: c.y, w: c.w, h: c.h };
    else S.crop = { x: c.x, y: o.h - (c.y + c.h), w: c.w, h: c.h };
  }
  function resetCrop() {
    const o = oriented();
    S.crop = { x: 0, y: 0, w: o.w, h: o.h };
  }

  /* ---------- layers ---------- */
  let lseq = 0;
  function uid(p) { return (p || 'a') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function baseLayer() {
    return { id: 'base', name: 'الصورة', kind: 'base', opacity: 1, blend: 'source-over', visible: true, strokes: [] };
  }

  function addLayer(name) {
    const o = oriented();
    const cv = document.createElement('canvas');
    cv.width = o.w; cv.height = o.h;
    const l = {
      id: uid('l'), name: name || ('طبقة ' + (++lseq)), kind: 'pixel',
      opacity: 1, blend: 'source-over', visible: true, strokes: [],
      tf: { x: 0, y: 0, s: 1, rot: 0 }
    };
    S.canvases[l.id] = cv;
    const at = S.layers.findIndex(x => x.id === S.activeId);
    S.layers.splice(at >= 0 ? at + 1 : S.layers.length, 0, l);
    S.activeId = l.id;
    return l;
  }

  /* turn the background photo into a real pixel layer so clone / dodge / burn
     and the eraser have pixels to work on (Photoshop's "rasterize") */
  function rasterizeBase() {
    const l = S.layers.find(x => x.kind === 'base');
    if (!l) return activeLayer();
    if (!S.img) return l;
    const o = oriented();
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(o.w));
    cv.height = Math.max(1, Math.round(o.h));
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (G.Render && G.Render.drawSource) G.Render.drawSource(ctx);
    S.canvases[l.id] = cv;
    l.kind = 'pixel';
    l.name = 'الصورة';
    S.activeId = l.id;
    return l;
  }

  function activeLayer() {
    return S.layers.find(l => l.id === S.activeId) || S.layers[0] || null;
  }
  function layerCanvas(id) { return S.canvases[id] || null; }
  function layerCtx(id) {
    const cv = S.canvases[id];
    return cv ? cv.getContext('2d', { willReadFrequently: true }) : null;
  }
  /* rotate every pixel layer's canvas when the whole document turns 90° */
  function rotateCanvases(dir) {
    const one = dir > 0;
    const turn = (src) => {
      const cv = document.createElement('canvas');
      cv.width = src.height; cv.height = src.width;
      const c = cv.getContext('2d');
      c.translate(cv.width / 2, cv.height / 2);
      c.rotate((one ? 1 : -1) * Math.PI / 2);
      c.drawImage(src, -src.width / 2, -src.height / 2);
      return cv;
    };
    if (S.masks) Object.keys(S.masks).forEach((id) => { if (S.masks[id] && S.masks[id].width) S.masks[id] = turn(S.masks[id]); });
    Object.keys(S.canvases).forEach((id) => {
      const src = S.canvases[id];
      if (!src || !src.width) return;
      const cv = document.createElement('canvas');
      cv.width = src.height; cv.height = src.width;
      const ctx = cv.getContext('2d');
      ctx.translate(cv.width / 2, cv.height / 2);
      ctx.rotate((one ? 1 : -1) * Math.PI / 2);
      ctx.drawImage(src, -src.width / 2, -src.height / 2);
      S.canvases[id] = cv;
    });
  }

  /* ---------- layer masks ---------- */
  function addMask(id, fromSelection) {
    const l = S.layers.find(x => x.id === id);
    if (!l) return null;
    const o = oriented();
    const cv = document.createElement('canvas');
    cv.width = o.w; cv.height = o.h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, o.w, o.h);
    if (fromSelection && S.sel && S.sel.active && S.sel.canvas) {
      // the mask is an alpha channel: opaque where the layer shows, transparent where it hides
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(S.sel.canvas, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
    S.masks = S.masks || {};
    S.masks[id] = cv;
    l.mask = true;
    l.maskOn = true;
    return cv;
  }
  function removeMask(id) {
    if (S.masks) delete S.masks[id];
    const l = S.layers.find(x => x.id === id);
    if (l) { l.mask = false; l.maskOn = false; }
  }
  function maskFor(id) { return (S.masks && S.masks[id]) || null; }

  function deleteLayer(id) {
    if (S.layers.length <= 1) return false;
    const i = S.layers.findIndex(l => l.id === id);
    if (i < 0) return false;
    S.layers.splice(i, 1);
    if (S.activeId === id) S.activeId = (S.layers[Math.min(i, S.layers.length - 1)] || S.layers[0]).id;
    return true;
  }
  /* copy a layer with its pixels and its mask, right above the original */
  function duplicateLayer(id) {
    const l = S.layers.find(x => x.id === (id || S.activeId));
    if (!l) return null;
    const nid = uid('l');
    const copy = Object.assign({}, l, { id: nid, name: (l.name || 'طبقة') + ' نسخة' });
    copy.strokes = JSON.parse(JSON.stringify(l.strokes || []));
    copy.tf = l.tf ? Object.assign({}, l.tf) : null;
    const src = S.canvases[l.id];
    if (src) {
      const cv = document.createElement('canvas');
      cv.width = src.width; cv.height = src.height;
      cv.getContext('2d').drawImage(src, 0, 0);
      S.canvases[nid] = cv;
    }
    const m = S.masks && S.masks[l.id];
    if (m && m.width) {
      const mc = document.createElement('canvas');
      mc.width = m.width; mc.height = m.height;
      mc.getContext('2d').drawImage(m, 0, 0);
      S.masks[nid] = mc;
    }
    S.layers.splice(S.layers.indexOf(l) + 1, 0, copy);
    S.activeId = nid;
    return copy;
  }

  /* ---------- merge down ----------
     Bake the active layer into the one under it. The result is exactly what was
     on screen only while both layers are plain: a blend mode or a mask on the
     lower layer would have to be flattened against the pixels below it, which is
     a different picture. The old canvas of the lower layer is kept for undo. */
  function canMergeDown(id) {
    const i = S.layers.findIndex(l => l.id === (id || S.activeId));
    if (i <= 0) return { ok: false, why: 'مفيش طبقة تحت الطبقة دي' };
    const up = S.layers[i], low = S.layers[i - 1];
    if (!up.visible) return { ok: false, why: 'الطبقة دي مخفية — ظهّرها الأول' };
    if ((up.blend || 'source-over') !== 'source-over' || (low.blend || 'source-over') !== 'source-over')
      return { ok: false, why: 'الدمج محتاج وضع الدمج «عادي» في الطبقتين' };
    if (Math.abs((low.opacity == null ? 1 : low.opacity) - 1) > 0.001)
      return { ok: false, why: 'شفافية الطبقة اللي تحت لازم تكون ١٠٠٪' };
    if (low.mask && low.maskOn !== false) return { ok: false, why: 'الطبقة اللي تحت عليها قناع — اقفله أو امسحه الأول' };
    const t = low.tf;
    if (t && (t.x || t.y || (t.s != null && t.s !== 1) || t.rot || t.fx === -1 || t.fy === -1))
      return { ok: false, why: 'الطبقة اللي تحت متحركة أو متكبّرة — رجّعها لأصلها الأول' };
    return { ok: true, up, low, i };
  }

  function mergeDown(id) {
    const chk = canMergeDown(id);
    if (!chk.ok) return chk;
    const up = chk.up;
    const o = oriented();
    /* the photo has no pixels of its own until it is rasterized */
    if (chk.low.kind === 'base') { const keep = S.activeId; rasterizeBase(); S.activeId = keep; }
    const low = S.layers.find(l => l.id === chk.low.id);
    if (!low) return { ok: false, why: 'مش لاقي الطبقة اللي تحت' };
    const lowCv = S.canvases[low.id];
    if (!lowCv) return { ok: false, why: 'الطبقة اللي تحت مفيهاش بكسلات' };
    const W = Math.max(o.w, lowCv.width), H = Math.max(o.h, lowCv.height);
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(lowCv, 0, 0);
    /* the upper layer, with its own mask, transform, opacity and strokes baked in */
    const tmp = document.createElement('canvas');
    tmp.width = W; tmp.height = H;
    const tctx = tmp.getContext('2d');
    const upCv = S.canvases[up.id];
    if (upCv) tctx.drawImage(upCv, 0, 0);
    const mk = (up.mask && up.maskOn !== false) ? maskFor(up.id) : null;
    if (mk) {
      tctx.globalCompositeOperation = 'destination-in';
      tctx.drawImage(mk, 0, 0);
      tctx.globalCompositeOperation = 'source-over';
    }
    ctx.save();
    ctx.globalAlpha = up.opacity == null ? 1 : up.opacity;
    const tf = up.tf || { x: 0, y: 0, s: 1, rot: 0 };
    if (tf.x || tf.y || tf.s !== 1 || tf.rot || tf.fx === -1 || tf.fy === -1) {
      ctx.translate(o.w / 2 + tf.x, o.h / 2 + tf.y);
      ctx.rotate((tf.rot || 0) * Math.PI / 180);
      ctx.scale(tf.s * (tf.fx || 1), tf.s * (tf.fy || 1));
      ctx.translate(-o.w / 2, -o.h / 2);
    }
    ctx.drawImage(tmp, 0, 0);
    if (up.strokes && up.strokes.length && G.Render && G.Render.drawStrokes) G.Render.drawStrokes(ctx, up.strokes);
    ctx.restore();
    const oldLow = S.canvases[low.id];
    S.canvases[low.id] = out;
    S.layers.splice(chk.i, 1);
    S.activeId = low.id;
    return { ok: true, swap: { layerId: low.id, before: oldLow, after: out }, upName: up.name, lowName: low.name };
  }

  function moveLayer(id, dir) {
    const i = S.layers.findIndex(l => l.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= S.layers.length) return false;
    const t = S.layers[i]; S.layers[i] = S.layers[j]; S.layers[j] = t;
    return true;
  }
  function setLayer(id, patch) {
    const l = S.layers.find(x => x.id === id);
    if (l) Object.assign(l, patch);
    return l;
  }

  /* ---------- selection ---------- */
  function selCanvas(make) {
    const o = oriented();
    if (!S.sel || !S.sel.canvas || S.sel.canvas.width !== o.w || S.sel.canvas.height !== o.h) {
      if (!make) return null;
      const cv = document.createElement('canvas');
      cv.width = o.w; cv.height = o.h;
      S.sel = { canvas: cv, active: false };
    }
    return S.sel.canvas;
  }
  function clearSelection() {
    S.sel = null;
    if (G.UI && G.UI.panel === 'select') S.sel = { canvas: null, active: false };
  }
  function maskBBox() {
    const cv = S.sel && S.sel.canvas;
    if (!cv || !S.sel.active) return null;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (let y = 0; y < cv.height; y++) {
      const row = y * cv.width * 4;
      for (let x = 0; x < cv.width; x++) {
        if (d[row + x * 4 + 3] > 8) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  function selectAll() {
    const cv = selCanvas(true);
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    S.sel.active = true;
  }
  function invertSelection() {
    const cv = selCanvas(true);
    const tmp = document.createElement('canvas');
    tmp.width = cv.width; tmp.height = cv.height;
    tmp.getContext('2d').drawImage(cv, 0, 0);
    const ctx = cv.getContext('2d');
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(tmp, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    S.sel.active = true;
  }
  function selectionActive(on) {
    if (!S.sel) selCanvas(true);
    S.sel.active = on !== false;
  }
  function hasSelection() { return !!(S.sel && S.sel.active); }

  /* ---------- history ---------- */
  function layerMeta() {
    return S.layers.map(l => ({
      id: l.id, name: l.name, kind: l.kind, opacity: l.opacity,
      blend: l.blend, visible: l.visible, strokes: l.strokes,
      mask: !!l.mask, maskOn: l.maskOn !== false, tf: l.tf || null
    }));
  }
  function snap() {
    return JSON.stringify({
      rot90: S.rot90, flipH: S.flipH, flipV: S.flipV, angle: S.angle,
      crop: S.crop, resize: S.resize, adj: S.adj, filterId: S.filterId, ann: S.ann,
      layers: layerMeta(), activeId: S.activeId
    });
  }
  function apply(s) {
    const d = JSON.parse(s);
    Object.assign(S, d);
    /* the tone curve is created the first time the adjust panel opens, so a
       snapshot taken before that has no curve key; restoring it must not leave
       the curve editor holding nothing */
    if (S.adj && !Array.isArray(S.adj.curve)) S.adj.curve = [[0, 0], [255, 255]];
    if (!S.layers || !S.layers.length) S.layers = [baseLayer()];
    if (!S.layers.find(l => l.id === S.activeId)) S.activeId = S.layers[S.layers.length - 1].id;
  }
  function push(patches) {
    if (!S.img) return;
    const s = snap();
    const entry = { snap: s, patches: patches || [] };
    if (S.hist[S.histI] && S.hist[S.histI].snap === s && !entry.patches.length) return;
    S.hist = S.hist.slice(0, S.histI + 1);
    S.hist.push(entry);
    if (S.hist.length > 60) S.hist.shift();
    S.histI = S.hist.length - 1;
    updateHistBtns();
    if (G.Save && G.Save.schedule) G.Save.schedule();
  }
  function resetHistory() {
    S.hist = [{ snap: snap(), patches: [] }];
    S.histI = 0;
    updateHistBtns();
  }
  function applyPatches(entry, dir) {
    for (const p of entry.patches) {
      /* a merge keeps the two canvases and only swaps which one a layer points at,
         so undoing it costs nothing but the pointer */
      if (p.swap) { S.canvases[p.swap.layerId] = dir === 'undo' ? p.swap.before : p.swap.after; continue; }
      const cv = p.mask ? maskFor(p.layerId) : layerCanvas(p.layerId);
      if (!cv) continue;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      const data = dir === 'undo' ? p.before : p.after;
      if (data) ctx.putImageData(data, p.x, p.y);
    }
  }
  function undo() {
    if (S.histI <= 0) return false;
    const cur = S.hist[S.histI];
    applyPatches(cur, 'undo');
    S.histI--;
    apply(S.hist[S.histI].snap);
    afterHist();
    return true;
  }
  function redo() {
    if (S.histI >= S.hist.length - 1) return false;
    S.histI++;
    const entry = S.hist[S.histI];
    apply(entry.snap);
    applyPatches(entry, 'redo');
    afterHist();
    return true;
  }
  function afterHist() {
    updateHistBtns();
    if (G.UI && G.UI.syncFromState) G.UI.syncFromState();
    if (G.Render) G.Render.preview();
  }
  function updateHistBtns() {
    const u = $('#btnUndo'), r = $('#btnRedo');
    if (u) u.disabled = S.histI <= 0;
    if (r) r.disabled = S.histI >= S.hist.length - 1;
  }

  /* ---------- image loading ---------- */
  async function loadFile(file) {
    if (!file) return null;
    if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|gif|bmp|avif|heic)$/i.test(file.name || '')) {
      toast('الملف ده مش صورة أقدر أفتحها — الأداة بتفتح JPG وPNG وWEBP', 3200);
      return null;
    }
    S.name = (file.name || 'image').replace(/\.[^.]+$/, '') || 'imageforge';
    const bmp = await decodeImage(file);
    const ok = setImage(bmp);
    if (ok) await warnIfTruncated(file);
    return ok;
  }

  /* A JPEG that was cut off still decodes - the browser paints whatever arrived and stops -
     so the picture looks opened while a band of it is missing. Every complete JPEG ends with
     the EOI marker FF D9, so two bytes at the end of the file settle it, with no decoder work. */
  async function warnIfTruncated(file) {
    const isJpeg = /\.jpe?g$/i.test(file.name || '') || /jpeg/i.test(file.type || '');
    if (!isJpeg || !file.size || file.size < 4) return;
    try {
      const tail = new Uint8Array(await file.slice(file.size - 2).arrayBuffer());
      S.truncated = !(tail.length === 2 && tail[0] === 0xFF && tail[1] === 0xD9);
    } catch (e) { S.truncated = false; }
  }

  /* What this device does with createImageBitmap is learned once and remembered: a machine
     that has never answered is not asked again for the rest of the session, so one bad call
     cannot cost eight seconds on every open. A machine that answered quickly keeps the
     deadline for the odd hang, and a fallback is logged once so a later round can see it. */
  let cibState = 'unknown';   // 'unknown' | 'good' | 'broken'
  let cibLogged = false;
  const nowMs = () => ((window.performance && performance.now) ? performance.now() : Date.now());

  async function decodeImage(file) {
    if (cibState === 'broken') return loadViaImg(file);
    const t0 = nowMs();
    try {
      const bmp = await decodeWithTimeout(file, 8000);
      const ms = nowMs() - t0;
      if (cibState === 'unknown') cibState = ms < 1500 ? 'good' : 'broken';
      if (ms > 4000) console.info('[ImageForge] createImageBitmap took ' + Math.round(ms) + 'ms for ' + (file.name || 'an image'));
      return bmp;
    } catch (e) {
      cibState = 'broken';
      if (!cibLogged) {
        cibLogged = true;
        console.info('[ImageForge] createImageBitmap did not answer; decoding through an image element for the rest of this session. ' + ((e && e.message) || e));
      }
      return loadViaImg(file);
    }
  }

  function decodeWithTimeout(file, ms) {
    return new Promise((res, rej) => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; rej(new Error("decode timeout")); } }, ms);
      createImageBitmap(file).then((bmp) => { if (done) return; done = true; clearTimeout(timer); res(bmp); })
        .catch((e) => { if (done) return; done = true; clearTimeout(timer); rej(e); });
    });
  }

  function loadViaImg(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); res(im); };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('decode failed')); };
      im.src = url;
    });
  }

  function setImage(src) {
    if (!src) return null;
    S.img = src;
    S.srcW = src.width || src.naturalWidth;
    S.srcH = src.height || src.naturalHeight;
    if (!S.srcW || !S.srcH) { toast('مش عارف أقرا الصورة دي'); return null; }
    /* The help page says about 50 megapixels is fine and larger may fail to save on a
       small phone. Say it at the moment the photo is opened, not after a failed save. */
    const mp = (S.srcW * S.srcH) / 1e6;
    if (mp > 50) {
      toast('الصورة دي كبيرة: ' + Math.round(mp) + ' ميجابكسل. ممكن الحفظ يفشل على موبايل بإمكانيات محدودة — صغّرها من «حجم» الأول لو حصل.', 4600);
    }
    S.rot90 = 0; S.flipH = false; S.flipV = false; S.angle = 0;
    S.resize = null;
    S.adj = Object.assign({}, G.Presets.ZERO);
    S.filterId = 'none';
    S.ann = []; S.selId = null;
    S.view = { zoom: 1, x: 0, y: 0 };
    clearSelection();
    lseq = 0;
    S.canvases = {};
    S.layers = [baseLayer()];
    S.activeId = 'base';
    resetCrop();
    resetHistory();
    if (G.Save && G.Save.schedule) G.Save.schedule();
    if (G.UI) G.UI.onImageLoaded();
    return S;
  }

  /* ---------- annotations (text / shapes above all layers) ---------- */
  /* Text tool font stacks. The Kufi and Mono faces are self-hosted (see fonts/),
     so an old project that stored the system names still has to resolve to them. */
  const FONT_ALIAS = {
    '"Noto Kufi Arabic",system-ui': '"IF Kufi",system-ui',
    'Noto Kufi Arabic': '"IF Kufi",system-ui',
    '"Courier New",monospace': '"IF Mono",ui-monospace,"Courier New",monospace',
    'monospace': '"IF Mono",ui-monospace,"Courier New",monospace'
  };
  function normFont(f) { return FONT_ALIAS[f] || f || 'system-ui'; }

  function selected() { return S.ann.find(a => a.id === S.selId) || null; }
  function addAnn(a) { a.id = a.id || uid('a'); if (a.rot == null) a.rot = 0; S.ann.push(a); S.selId = a.id; return a; }

  /* bounding box of an annotation in document pixels */
  let _mctx2 = null;
  function annBBox(a) {
    if (!_mctx2) _mctx2 = document.createElement('canvas').getContext('2d');
    if (a.type === 'text') {
      _mctx2.font = (a.bold ? '700 ' : '400 ') + a.size + 'px ' + a.font;
      const lines = String(a.text).split('\n');
      const w = Math.max(...lines.map(l => _mctx2.measureText(l).width), 12);
      const h = lines.length * a.size * 1.25;
      const x = a.align === 'right' ? a.x - w : a.align === 'center' ? a.x - w / 2 : a.x;
      return { x, y: a.y, w, h, rot: a.rot || 0, cx: x + w / 2, cy: a.y + h / 2 };
    }
    const x0 = Math.min(a.x1, a.x2), y0 = Math.min(a.y1, a.y2);
    const w = Math.abs(a.x2 - a.x1), h = Math.abs(a.y2 - a.y1);
    return { x: x0, y: y0, w, h, rot: a.rot || 0, cx: x0 + w / 2, cy: y0 + h / 2 };
  }
  function removeAnn(id) {
    S.ann = S.ann.filter(a => a.id !== id);
    if (S.selId === id) S.selId = null;
  }

  /* ---------- ui helpers ---------- */
  let toastT = null;
  /* One toast element, so two things failing at once used to mean the second message
     replaced the first - and a filter that did not save could bury a warning that the
     project itself was not being saved. Messages now queue two deep, ordered by what
     matters rather than by what fired first: 3 = work may be lost, 2 = something failed,
     1 = it worked. A confirmation never displaces a warning. */
  const toastQ = [];
  let toastBusy = false;
  function toast(msg, ms, pri) {
    const item = { msg: msg, ms: ms || 1900, pri: pri == null ? 1 : pri };
    if (toastBusy) {
      toastQ.push(item);
      toastQ.sort((a, b) => b.pri - a.pri);
      if (toastQ.length > 2) toastQ.length = 2;
      return;
    }
    showToast(item);
  }
  function showToast(item) {
    const t = $('#toast');
    if (!t) return;
    toastBusy = true;
    t.textContent = item.msg;
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => {
      t.classList.remove('on');
      toastBusy = false;
      if (toastQ.length) showToast(toastQ.shift());
    }, item.ms);
  }
  function busy(on, text) {
    const b = $('#busy');
    if (!b) return;
    if (text) $('#busyText').textContent = text;
    b.hidden = !on;
  }
  function nextFrame() { return new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); }

  G.$ = $; G.$$ = $$; G.clamp = clamp;
  /* The Arabic webfont arrives after the first layout, and every label gets taller when
     it does. Anything that measures the page and then sizes something from that
     measurement is wrong until it runs again, so it registers here once and this runs it
     after the font loads and after the window changes shape. */
  G.Remeasure = G.Remeasure || (function () {
    const jobs = [];
    const run = () => { jobs.forEach((f) => { try { f(); } catch (e) { /* one bad job must not stop the rest */ } }); };
    const later = () => requestAnimationFrame(run);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => setTimeout(later, 30));
    window.addEventListener('resize', later);
    window.addEventListener('orientationchange', later);
    return { add(f) { jobs.push(f); return f; }, run: later };
  })();

  G.Core = {
    S, oriented, outSize, resetCrop, rotateCrop, flipCrop,
    push, undo, redo, resetHistory, updateHistBtns, snap,
    loadFile, setImage, uid, selected, addAnn, removeAnn, normFont,
    baseLayer, addLayer, duplicateLayer, activeLayer, rasterizeBase, annBBox, layerCanvas, layerCtx, deleteLayer, moveLayer, setLayer, rotateCanvases, addMask, removeMask, maskFor,
    mergeDown, canMergeDown,
    selCanvas, clearSelection, hasSelection, maskBBox, selectAll, invertSelection, selectionActive,
    toast, busy, nextFrame
  };
})(window);
