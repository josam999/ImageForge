/* ImageForge — state, geometry and history. */
(function (G) {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const round = Math.round;

  const S = {
    img: null,          // ImageBitmap | HTMLImageElement
    srcW: 0, srcH: 0,
    rot90: 0,           // quarter turns clockwise
    flipH: false, flipV: false,
    angle: 0,           // straighten, degrees
    crop: null,         // {x,y,w,h} in oriented pixels
    resize: null,       // {w,h} or null = natural
    adj: Object.assign({}, G.Presets.ZERO),
    filterId: 'none',
    ann: [],            // annotations in doc pixels
    selId: null,
    name: 'imageforge',
    viewScale: 1,       // preview px per doc px
    tool: null,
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
  function rotateCrop(dir) { // dir: +1 clockwise quarter turn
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

  /* ---------- history ---------- */
  function snap() {
    return JSON.stringify({
      rot90: S.rot90, flipH: S.flipH, flipV: S.flipV, angle: S.angle,
      crop: S.crop, resize: S.resize, adj: S.adj, filterId: S.filterId, ann: S.ann
    });
  }
  function apply(s) {
    const d = JSON.parse(s);
    Object.assign(S, d);
  }
  function push() {
    if (!S.img) return;
    const s = snap();
    if (S.hist[S.histI] === s) return;
    S.hist = S.hist.slice(0, S.histI + 1);
    S.hist.push(s);
    if (S.hist.length > 60) S.hist.shift();
    S.histI = S.hist.length - 1;
    updateHistBtns();
  }
  function resetHistory() {
    S.hist = [snap()]; S.histI = 0; updateHistBtns();
  }
  function undo() {
    if (S.histI <= 0) return false;
    S.histI--; apply(S.hist[S.histI]); afterHist(); return true;
  }
  function redo() {
    if (S.histI >= S.hist.length - 1) return false;
    S.histI++; apply(S.hist[S.histI]); afterHist(); return true;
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
      toast('الملف ده مش صورة');
      return null;
    }
    S.name = (file.name || 'image').replace(/\.[^.]+$/, '') || 'imageforge';
    let bmp = null;
    try {
      bmp = await createImageBitmap(file);
    } catch (e) {
      bmp = await loadViaImg(file);
    }
    return setImage(bmp);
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
    S.rot90 = 0; S.flipH = false; S.flipV = false; S.angle = 0;
    S.resize = null;
    S.adj = Object.assign({}, G.Presets.ZERO);
    S.filterId = 'none';
    S.ann = []; S.selId = null;
    resetCrop();
    resetHistory();
    if (G.UI) G.UI.onImageLoaded();
    return S;
  }

  /* ---------- annotations ---------- */
  function uid() { return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function selected() { return S.ann.find(a => a.id === S.selId) || null; }
  function addAnn(a) { a.id = a.id || uid(); S.ann.push(a); S.selId = a.id; return a; }
  function removeAnn(id) {
    S.ann = S.ann.filter(a => a.id !== id);
    if (S.selId === id) S.selId = null;
  }

  /* ---------- ui helpers ---------- */
  let toastT = null;
  function toast(msg, ms) {
    const t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), ms || 1900);
  }
  function busy(on, text) {
    const b = $('#busy');
    if (!b) return;
    if (text) $('#busyText').textContent = text;
    b.hidden = !on;
  }
  function nextFrame() { return new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); }

  G.$ = $; G.$$ = $$; G.clamp = clamp;
  G.Core = {
    S, oriented, outSize, resetCrop, rotateCrop, flipCrop,
    push, undo, redo, resetHistory, updateHistBtns, snap,
    loadFile, setImage, uid, selected, addAnn, removeAnn,
    toast, busy, nextFrame
  };
})(window);
