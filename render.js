/* ImageForge — the render pipeline: layers, then colour, then annotations.
   One function draws the whole document at any resolution, so the preview and
   the export can never drift apart. */
(function (G) {
  'use strict';
  const { S, oriented, outSize } = G.Core;
  const clamp = G.clamp;
  const RAD = Math.PI / 180;

  /* ---------- scratch canvases ---------- */
  function scratch(name, W, H) {
    const key = '_sc_' + name;
    let o = scratch[key];
    if (!o) o = scratch[key] = { cv: document.createElement('canvas'), ctx: null };
    if (o.cv.width !== W || o.cv.height !== H) { o.cv.width = W; o.cv.height = H; o.ctx = null; }
    if (!o.ctx) o.ctx = o.cv.getContext('2d', { willReadFrequently: name === 'A' });
    return o;
  }
  function releaseScratch() {
    ['L', 'A', 'M', 'S'].forEach(n => {
      const o = scratch['_sc_' + n];
      if (o) { o.cv.width = 0; o.cv.height = 0; o.ctx = null; }
    });
  }

  /* ---------- colour ---------- */
  function filterString(adj, pxScale) {
    const parts = [];
    const bright = (adj.brightness / 100) * (1 + adj.exposure / 150);
    parts.push('brightness(' + (bright * 100).toFixed(1) + '%)');
    parts.push('contrast(' + adj.contrast.toFixed(1) + '%)');
    parts.push('saturate(' + adj.saturation.toFixed(1) + '%)');
    if (adj.hue) parts.push('hue-rotate(' + adj.hue.toFixed(1) + 'deg)');
    if (adj.blur > 0.02) parts.push('blur(' + (adj.blur * pxScale).toFixed(2) + 'px)');
    return parts.join(' ');
  }

  function coverFactor(angle, w, h) {
    if (!angle) return 1;
    const a = Math.abs(angle) * RAD;
    const c = Math.cos(a), s = Math.sin(a);
    return Math.max(c + s * (h / w), c + s * (w / h));
  }

  /* maps oriented image space -> document space (crop + straighten + flips) */
  function stageTransform(ctx, W, H) {
    const o = oriented();
    const c = S.crop;
    const sx = W / c.w, sy = H / c.h;
    const k = coverFactor(S.angle, c.w, c.h);
    ctx.translate(W / 2, H / 2);
    ctx.rotate(S.angle * RAD);
    ctx.scale(sx * k, sy * k);
    ctx.translate(-(c.x + c.w / 2), -(c.y + c.h / 2));
    if (S.flipH || S.flipV) {
      ctx.translate(o.w / 2, o.h / 2);
      ctx.scale(S.flipH ? -1 : 1, S.flipV ? -1 : 1);
      ctx.translate(-o.w / 2, -o.h / 2);
    }
  }

  function drawSource(ctx) {
    const o = oriented();
    ctx.save();
    switch (S.rot90 & 3) {
      case 1: ctx.translate(o.w, 0); ctx.rotate(Math.PI / 2); break;
      case 2: ctx.translate(o.w, o.h); ctx.rotate(Math.PI); break;
      case 3: ctx.translate(0, o.h); ctx.rotate(-Math.PI / 2); break;
    }
    ctx.drawImage(S.img, 0, 0, S.srcW, S.srcH);
    ctx.restore();
  }

  function drawStrokes(ctx, strokes) {
    if (!strokes || !strokes.length) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const a of strokes) {
      if (!a.pts || a.pts.length < 1) continue;
      ctx.save();
      ctx.globalCompositeOperation = a.erase ? 'destination-out' : 'source-over';
      ctx.strokeStyle = a.color;
      ctx.lineWidth = a.width;
      ctx.globalAlpha = a.alpha == null ? 1 : a.alpha;
      ctx.beginPath();
      ctx.moveTo(a.pts[0][0], a.pts[0][1]);
      if (a.pts.length === 2) ctx.lineTo(a.pts[1][0], a.pts[1][1]);
      else {
        for (let i = 1; i < a.pts.length - 1; i++) {
          const mx = (a.pts[i][0] + a.pts[i + 1][0]) / 2;
          const my = (a.pts[i][1] + a.pts[i + 1][1]) / 2;
          ctx.quadraticCurveTo(a.pts[i][0], a.pts[i][1], mx, my);
        }
        const last = a.pts[a.pts.length - 1];
        ctx.lineTo(last[0], last[1]);
      }
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---------- layers ---------- */
  function compositeLayers(ctx, W, H) {
    ctx.clearRect(0, 0, W, H);
    if (!S.img || !S.crop) return;
    for (const l of S.layers) {
      if (!l.visible || l.opacity <= 0.001) continue;
      ctx.save();
      ctx.globalAlpha = l.opacity;
      ctx.globalCompositeOperation = l.blend || 'source-over';
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      stageTransform(ctx, W, H);
      const mk = (l.mask && l.maskOn !== false) ? G.Core.maskFor(l.id) : null;
      const tf = l.tf;
      if (tf && (tf.x || tf.y || tf.s !== 1 || tf.rot || tf.fx === -1 || tf.fy === -1)) {
        const o = oriented();
        ctx.translate(o.w / 2 + tf.x, o.h / 2 + tf.y);
        ctx.rotate(tf.rot * Math.PI / 180);
        ctx.scale(tf.s * (tf.fx || 1), tf.s * (tf.fy || 1));
        ctx.translate(-o.w / 2, -o.h / 2);
      }
      if (l.kind === 'base' || mk) {
        const o = oriented();
        const tmp = document.createElement('canvas');
        tmp.width = o.w; tmp.height = o.h;
        const tctx = tmp.getContext('2d');
        if (l.kind === 'base') drawSource(tctx);
        else {
          const cv = S.canvases[l.id];
          if (cv) tctx.drawImage(cv, 0, 0);
        }
        if (mk) {
          tctx.globalCompositeOperation = 'destination-in';
          tctx.drawImage(mk, 0, 0);
          tctx.globalCompositeOperation = 'source-over';
        }
        ctx.drawImage(tmp, 0, 0);
      } else {
        const cv = S.canvases[l.id];
        if (cv) ctx.drawImage(cv, 0, 0);
      }
      drawStrokes(ctx, l.strokes);
      ctx.restore();
    }
  }

  /* layers flattened in oriented image space, for the magic wand's colour sample */
  function compositeOriented(ctx) {
    const o = oriented();
    ctx.clearRect(0, 0, o.w, o.h);
    if (!S.img) return;
    for (const l of S.layers) {
      if (!l.visible || l.opacity <= 0.001) continue;
      ctx.save();
      ctx.globalAlpha = l.opacity;
      ctx.globalCompositeOperation = l.blend || 'source-over';
      const mk = (l.mask && l.maskOn !== false) ? G.Core.maskFor(l.id) : null;
      const tf = l.tf;
      if (tf && (tf.x || tf.y || tf.s !== 1 || tf.rot || tf.fx === -1 || tf.fy === -1)) {
        const o = oriented();
        ctx.translate(o.w / 2 + tf.x, o.h / 2 + tf.y);
        ctx.rotate(tf.rot * Math.PI / 180);
        ctx.scale(tf.s * (tf.fx || 1), tf.s * (tf.fy || 1));
        ctx.translate(-o.w / 2, -o.h / 2);
      }
      if (l.kind === 'base' || mk) {
        const tmp = scratch('K', oriented().w, oriented().h);
        tmp.ctx.clearRect(0, 0, oriented().w, oriented().h);
        if (l.kind === 'base') drawSource(tmp.ctx);
        else {
          const cv = S.canvases[l.id];
          if (cv) tmp.ctx.drawImage(cv, 0, 0);
        }
        if (mk) {
          tmp.ctx.globalCompositeOperation = 'destination-in';
          tmp.ctx.drawImage(mk, 0, 0);
          tmp.ctx.globalCompositeOperation = 'source-over';
        }
        ctx.drawImage(tmp.cv, 0, 0);
      } else {
        const cv = S.canvases[l.id];
        if (cv) ctx.drawImage(cv, 0, 0);
      }
      ctx.restore();
    }
  }

  /* ---------- adjustments applied to the composite ---------- */
  function applyAdjust(srcCtx, dstCtx, W, H) {
    const adj = S.adj;
    const sx = W / S.crop.w;
    dstCtx.clearRect(0, 0, W, H);
    dstCtx.save();
    dstCtx.filter = filterString(adj, sx);
    dstCtx.drawImage(srcCtx.canvas, 0, 0);
    dstCtx.restore();

    const t = adj.temperature;
    if (t) {
      dstCtx.save();
      dstCtx.globalCompositeOperation = 'soft-light';
      dstCtx.globalAlpha = Math.min(0.5, Math.abs(t) / 100 * 0.55);
      dstCtx.fillStyle = t > 0 ? '#ff8a2b' : '#3d7bff';
      dstCtx.fillRect(0, 0, W, H);
      dstCtx.restore();
    }
    const rec = G.Presets.get(S.filterId);
    if (rec && rec.tint) {
      dstCtx.save();
      dstCtx.globalCompositeOperation = 'soft-light';
      dstCtx.globalAlpha = rec.tint.alpha || 0.1;
      dstCtx.fillStyle = rec.tint.color;
      dstCtx.fillRect(0, 0, W, H);
      dstCtx.restore();
    }
    applyLUT(dstCtx, W, H);
    tonePass(dstCtx, W, H);
    if (adj.sharpen > 0.5) sharpen(dstCtx, W, H, adj.sharpen);
    if (adj.vignette > 0.5) {
      const g = dstCtx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.28, W / 2, H / 2, Math.max(W, H) * 0.72);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,' + (adj.vignette / 100 * 0.85).toFixed(3) + ')');
      dstCtx.save();
      dstCtx.globalCompositeOperation = 'multiply';
      dstCtx.fillStyle = g;
      dstCtx.fillRect(0, 0, W, H);
      dstCtx.restore();
    }
  }

  /* highlights, shadows, vibrance and tint: one pixel pass, only when one is set */
  function tonePass(ctx, W, H) {
    const a = S.adj;
    const hi = (a.highlights || 0) / 100;
    const sh = (a.shadows || 0) / 100;
    const vb = (a.vibrance || 0) / 100;
    const tn = (a.tint || 0) / 100;
    if (!hi && !sh && !vb && !tn) return;
    let img;
    try { img = ctx.getImageData(0, 0, W, H); } catch (e) { return; }
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i + 1], b = d[i + 2];
      const l = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (sh) {
        const w = (1 - l) * (1 - l);
        const k = sh * w * 65;
        r += k; g += k; b += k;
      }
      if (hi) {
        const w = l * l;
        const k = hi * w * 65;
        r += k; g += k; b += k;
      }
      if (vb) {
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        const sat = mx <= 0 ? 0 : (mx - mn) / mx;
        const w = 1 - Math.min(1, sat * 1.6);
        const f = 1 + vb * w * 1.1;
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        r = gray + (r - gray) * f;
        g = gray + (g - gray) * f;
        b = gray + (b - gray) * f;
      }
      if (tn) {
        const k = tn * 34;
        g -= k; r += k * 0.5; b += k * 0.5;
      }
      d[i] = r; d[i + 1] = g; d[i + 2] = b;
    }
    ctx.putImageData(img, 0, 0);
  }

  /* ---------- levels + curves as a 256-entry lookup table ---------- */
  function buildLUT() {
    const lv = S.adj.levels || { black: 0, white: 255, gamma: 1 };
    const pts = (S.adj.curve && S.adj.curve.length >= 2) ? S.adj.curve : [[0, 0], [255, 255]];
    const sorted = pts.slice().sort((a, b) => a[0] - b[0]);
    const lut = new Uint8Array(256);
    const span = Math.max(1, lv.white - lv.black);
    for (let i = 0; i < 256; i++) {
      let v = (i - lv.black) / span;
      v = v < 0 ? 0 : v > 1 ? 1 : v;
      if (lv.gamma && lv.gamma !== 1) v = Math.pow(v, 1 / lv.gamma);
      let x = v * 255;
      let out = x;
      for (let k = 0; k < sorted.length - 1; k++) {
        const a = sorted[k], b = sorted[k + 1];
        if (x >= a[0] && x <= b[0]) {
          const t = (x - a[0]) / Math.max(1, b[0] - a[0]);
          out = a[1] + (b[1] - a[1]) * t;
          break;
        }
        if (x > b[0] && k === sorted.length - 2) out = b[1];
        if (x < a[0] && k === 0) out = a[1];
      }
      lut[i] = clamp(Math.round(out), 0, 255);
    }
    return lut;
  }

  function lutIsIdentity(lut) {
    for (let i = 0; i < 256; i++) if (lut[i] !== i) return false;
    return true;
  }

  function applyLUT(ctx, W, H) {
    const lut = buildLUT();
    if (lutIsIdentity(lut)) return;
    let img;
    try { img = ctx.getImageData(0, 0, W, H); } catch (e) { return; }
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = lut[d[i]];
      d[i + 1] = lut[d[i + 1]];
      d[i + 2] = lut[d[i + 2]];
    }
    ctx.putImageData(img, 0, 0);
  }

  function sharpen(ctx, W, H, amount) {
    let img;
    try { img = ctx.getImageData(0, 0, W, H); } catch (e) { return; }
    const src = new Uint8ClampedArray(img.data);
    const out = img.data;
    const a = clamp(amount / 100, 0, 1) * 0.9;
    const w4 = W * 4;
    for (let y = 1; y < H - 1; y++) {
      let i = y * w4 + 4;
      for (let x = 1; x < W - 1; x++, i += 4) {
        for (let ch = 0; ch < 3; ch++) {
          const j = i + ch;
          const c = src[j];
          const v = c + a * (4 * c - src[j - 4] - src[j + 4] - src[j - w4] - src[j + w4]);
          out[j] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  /* the two endpoints of the tone curve can be dragged up and down on their own,
     which bends the whole tonal range without adding a point, so a two-point
     curve is only the default when both ends are still where they started */
  function curveIsDefault(c) {
    if (!c || c.length < 2) return true;
    if (c.length !== 2) return false;
    return c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 255 && c[1][1] === 255;
  }

  function adjustmentsAreIdentity() {
    const a = S.adj;
    const rec = G.Presets.get(S.filterId);
    const lv = a.levels || { black: 0, white: 255, gamma: 1 };
    const curveCustom = a.curve && !curveIsDefault(a.curve);
    const lvDirty = lv.black !== 0 || lv.white !== 255 || lv.gamma !== 1;
    return !lvDirty && !curveCustom && a.brightness === 100 && a.contrast === 100 && a.exposure === 0 && a.saturation === 100 &&
      a.temperature === 0 && a.hue === 0 && a.blur === 0 && a.sharpen === 0 && a.vignette === 0 &&
      !a.highlights && !a.shadows && !a.vibrance && !a.tint &&
      (!rec || !rec.tint);
  }

  /* ---------- selection mask into document space ---------- */
  function maskInto(ctx, W, H) {
    if (!G.Core.hasSelection()) return false;
    ctx.save();
    stageTransform(ctx, W, H);
    ctx.drawImage(S.sel.canvas, 0, 0);
    ctx.restore();
    return true;
  }

  /* ---------- annotations (text / shapes, document space) ---------- */
  function drawAnn(ctx, s) {
    if (!S.ann.length) return;
    ctx.save();
    ctx.scale(s, s);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const a of S.ann) {
      ctx.save();
      if (a.rot) {
        const bb = G.Core.annBBox(a);
        ctx.translate(bb.cx, bb.cy);
        ctx.rotate(a.rot * Math.PI / 180);
        ctx.translate(-bb.cx, -bb.cy);
      }
      if (a.type === 'rect' || a.type === 'ellipse') {
        const x = Math.min(a.x1, a.x2), y = Math.min(a.y1, a.y2);
        const w = Math.abs(a.x2 - a.x1), h = Math.abs(a.y2 - a.y1);
        ctx.strokeStyle = a.color; ctx.lineWidth = a.width;
        ctx.beginPath();
        if (a.type === 'rect') ctx.rect(x, y, w, h);
        else ctx.ellipse(x + w / 2, y + h / 2, Math.max(w / 2, .5), Math.max(h / 2, .5), 0, 0, Math.PI * 2);
        if (a.fill) { ctx.fillStyle = a.color; ctx.globalAlpha = 0.28; ctx.fill(); ctx.globalAlpha = 1; }
        ctx.stroke();
      } else if (a.type === 'line' || a.type === 'arrow') {
        ctx.strokeStyle = a.color; ctx.lineWidth = a.width;
        ctx.beginPath(); ctx.moveTo(a.x1, a.y1); ctx.lineTo(a.x2, a.y2); ctx.stroke();
        if (a.type === 'arrow') {
          const ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1);
          const head = Math.max(a.width * 3.2, 8);
          ctx.beginPath();
          ctx.moveTo(a.x2, a.y2);
          ctx.lineTo(a.x2 - head * Math.cos(ang - 0.45), a.y2 - head * Math.sin(ang - 0.45));
          ctx.moveTo(a.x2, a.y2);
          ctx.lineTo(a.x2 - head * Math.cos(ang + 0.45), a.y2 - head * Math.sin(ang + 0.45));
          ctx.stroke();
        }
      } else if (a.type === 'text') {
        ctx.font = (a.bold ? '700 ' : '400 ') + a.size + 'px ' + G.Core.normFont(a.font);
        ctx.textAlign = a.align || 'right';
        ctx.textBaseline = 'top';
        ctx.direction = 'rtl';
        const lines = String(a.text).split('\n');
        const lh = a.size * 1.25;
        lines.forEach((line, i) => {
          if (a.curve) { drawCurvedLine(ctx, line, a, a.x, a.y + i * lh); return; }
          if (a.shadow) {
            ctx.save();
            ctx.fillStyle = 'rgba(0,0,0,.55)';
            ctx.fillText(line, a.x + a.size * 0.04, a.y + i * lh + a.size * 0.04);
            ctx.restore();
          }
          ctx.fillStyle = a.color;
          ctx.fillText(line, a.x, a.y + i * lh);
        });
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---------- curved text ----------------------------------------------
     The browser shapes the line once (so Arabic keeps its joined letterforms),
     then the finished pixels are bent column by column along an arc. Nothing
     re-shapes per character, so nothing breaks into isolated forms. */
  const curveCache = new Map();
  function curvedLine(line, a) {
    const key = [line, a.size, G.Core.normFont(a.font), a.bold ? 1 : 0, a.color, a.shadow ? 1 : 0,
      Math.round(a.curve)].join('|');
    const hit = curveCache.get(key);
    if (hit) return hit;
    const fontStr = (a.bold ? '700 ' : '400 ') + a.size + 'px ' + G.Core.normFont(a.font);
    const meas = document.createElement('canvas').getContext('2d');
    meas.font = fontStr;
    const w = Math.max(2, Math.ceil(meas.measureText(line).width) + Math.ceil(a.size * 0.2));
    const amp = a.curve / 100 * a.size * 1.15;
    const pad = Math.ceil(Math.abs(amp)) + 2;
    const srcH = Math.ceil(a.size * 1.6);
    const src = document.createElement('canvas');
    src.width = w; src.height = srcH;
    const sc = src.getContext('2d');
    sc.font = fontStr;
    sc.textAlign = 'left';
    sc.textBaseline = 'middle';
    sc.direction = 'rtl';
    if (a.shadow) {
      sc.fillStyle = 'rgba(0,0,0,.55)';
      sc.fillText(line, a.size * 0.04, srcH / 2 + a.size * 0.05);
    }
    sc.fillStyle = a.color;
    sc.fillText(line, 0, srcH / 2);
    const out = document.createElement('canvas');
    out.width = w; out.height = srcH + pad * 2;
    const oc = out.getContext('2d');
    for (let x = 0; x < w; x++) {
      const t = w > 1 ? x / (w - 1) : 0;
      const dy = amp * (1 - Math.pow(2 * t - 1, 2));
      oc.drawImage(src, x, 0, 1, srcH, x, pad + dy, 1, srcH);
    }
    const rec = { cv: out, w: w, h: out.height, pad: pad };
    if (curveCache.size > 60) curveCache.clear();
    curveCache.set(key, rec);
    return rec;
  }
  function drawCurvedLine(ctx, line, a, x, yTop) {
    const rec = curvedLine(line, a);
    const align = a.align || 'right';
    let dx = x;
    if (align === 'right') dx = x - rec.w;
    else if (align === 'center') dx = x - rec.w / 2;
    ctx.drawImage(rec.cv, dx, yTop);
  }

  /* ---------- selection overlay for the preview ---------- */
  function drawSelOverlay(ctx, W, H) {
    if (!G.Core.hasSelection()) return;
    const s = scratch('S', W, H);
    s.ctx.clearRect(0, 0, W, H);
    maskInto(s.ctx, W, H);
    // tint the masked area violet
    s.ctx.save();
    s.ctx.globalCompositeOperation = 'source-in';
    s.ctx.fillStyle = '#7c6cff';
    s.ctx.fillRect(0, 0, W, H);
    s.ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.42;
    ctx.drawImage(s.cv, 0, 0);
    ctx.restore();
    // 1px rim: shift the mask in four directions and keep only what is not covered
    const rim = scratch('R', W, H);
    const r = rim.ctx;
    r.clearRect(0, 0, W, H);
    r.drawImage(s.cv, 0, 0);
    r.globalCompositeOperation = 'destination-out';
    r.drawImage(s.cv, 1, 0); r.drawImage(s.cv, -1, 0);
    r.drawImage(s.cv, 0, 1); r.drawImage(s.cv, 0, -1);
    r.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.drawImage(rim.cv, 0, 0);
    ctx.restore();
  }

  /* ---------- the whole document ---------- */
  function drawAll(ctx, W, H, opts) {
    opts = opts || {};
    ctx.clearRect(0, 0, W, H);
    /* JPEG has no alpha: a cut-out photo would come out on a black square, so
       the export paints the paper white first (the preview stays see-through) */
    if (opts.bg) { ctx.fillStyle = opts.bg; ctx.fillRect(0, 0, W, H); }
    if (!S.img || !S.crop) return;
    if (opts.original) {          // before/after: the photo exactly as it came in
      ctx.save();
      stageTransform(ctx, W, H);
      drawSource(ctx);
      ctx.restore();
      return;
    }

    const L = scratch('L', W, H);
    compositeLayers(L.ctx, W, H);

    let out = L;
    if (!adjustmentsAreIdentity()) {
      const A = scratch('A', W, H);
      applyAdjust(L.ctx, A.ctx, W, H);
      out = A;
    }

    ctx.drawImage(L.cv, 0, 0);
    if (out !== L) {
      if (G.Core.hasSelection()) {
        // the selection limits the colour adjustment, never the layer pixels
        const M = scratch('M', W, H);
        M.ctx.clearRect(0, 0, W, H);
        M.ctx.drawImage(out.cv, 0, 0);
        M.ctx.globalCompositeOperation = 'destination-in';
        maskInto(M.ctx, W, H);
        M.ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(M.cv, 0, 0);
      } else {
        ctx.drawImage(out.cv, 0, 0);
      }
    }

    drawAnn(ctx, W / S.crop.w);
    if (opts.overlay) drawSelOverlay(ctx, W, H);
  }

  /* ---------- preview ---------- */
  const view = () => document.getElementById('view');
  let rafId = 0;

  function preview() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(drawPreview);
  }

  if (G.Remeasure) G.Remeasure.add(() => { if (G.Core && G.Core.S && G.Core.S.img) preview(); });

  function drawPreview() {
    rafId = 0;
    const cv = view();
    if (!cv) return;
    if (!S.img) { cv.classList.add('hidden'); return; }
    cv.classList.remove('hidden');
    const { w: ow, h: oh } = outSize();
    /* On a desktop the stage keeps 340px of right padding for the side panel,
       and clientWidth counts padding, so fitting the photo to the stage made
       the canvas wider than the room it had; max-width then squeezed it
       sideways and the photo looked squashed. Measure the box it sits in. */
    const stage = document.getElementById('stage');
    const wrapBox = document.getElementById('canvasWrap');
    const availW = Math.max(80, (wrapBox ? wrapBox.clientWidth : stage.clientWidth) - 16);
    const availH = Math.max(80, (wrapBox ? wrapBox.clientHeight : stage.clientHeight) - 16);
    const fit = Math.min(availW / ow, availH / oh);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const zoom = S.view.zoom || 1;
    const cssW = Math.max(40, Math.round(ow * fit * zoom));
    const cssH = Math.max(40, Math.round(oh * fit * zoom));
    let pxW = Math.round(cssW * dpr), pxH = Math.round(cssH * dpr);
    // while a finger is down the preview is redrawn every frame; a lower pixel
    // budget keeps a 12MP layer from stuttering, and the sharp pass lands on release
    const maxPx = (G.UI && G.UI.stroking) ? 1300 : 2200;
    if (Math.max(pxW, pxH) > maxPx) {
      const k = maxPx / Math.max(pxW, pxH);
      pxW = Math.round(pxW * k); pxH = Math.round(pxH * k);
    }
    if (cv.width !== pxW || cv.height !== pxH) { cv.width = pxW; cv.height = pxH; }
    cv.style.width = cssW + 'px';
    cv.style.height = cssH + 'px';
    const zoomed = zoom > 1.01;
    cv.style.maxWidth = zoomed ? 'none' : '';
    cv.style.maxHeight = zoomed ? 'none' : '';
    const wr = document.getElementById('canvasWrap');
    if (wr) wr.classList.toggle('zoomed', zoomed);
    S.viewScale = pxW / ow;
    const ctx = cv.getContext('2d');
    drawAll(ctx, pxW, pxH, { overlay: (G.UI && G.UI.panel === 'select') || G.Core.hasSelection(),
      original: !!(G.UI && G.UI.compare) });
    if (G.UI && G.UI.afterRender) G.UI.afterRender();
  }

  /* ---------- export ---------- */
  async function toBlob(type, quality, maxSide) {
    let { w, h } = outSize();
    if (maxSide && Math.max(w, h) > maxSide) {
      const k = maxSide / Math.max(w, h);
      w = Math.max(1, Math.round(w * k));
      h = Math.max(1, Math.round(h * k));
    }
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    drawAll(ctx, w, h, { bg: type === 'image/jpeg' ? '#ffffff' : null });
    const res = await new Promise((resolve, reject) => {
      try {
        cv.toBlob(b => b ? resolve({ blob: b, w, h }) : reject(new Error('toBlob failed')), type, quality);
      } catch (e) { reject(e); }
    });
    cv.width = 0; cv.height = 0;
    releaseScratch();
    return res;
  }

  function canvasOfSize(w, h) {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    return cv;
  }

  G.Render = { preview, drawPreview, drawAll, toBlob, canvasOfSize, filterString, coverFactor, stageTransform, compositeLayers, compositeOriented, drawStrokes, drawSource, releaseScratch, drawSelOverlay };
})(window);
