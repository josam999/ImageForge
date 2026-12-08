/* ImageForge — the render pipeline. One function draws the whole document at any
   resolution, so the preview and the export can never drift apart. */
(function (G) {
  'use strict';
  const { S, oriented, outSize } = G.Core;
  const clamp = G.clamp;
  const RAD = Math.PI / 180;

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

  function drawOriented(ctx) {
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

  /* draws base image + colour work at W×H output pixels */
  function drawBase(ctx, W, H) {
    const o = oriented();
    const c = S.crop;
    const sx = W / c.w, sy = H / c.h;
    const k = coverFactor(S.angle, c.w, c.h);
    const adj = S.adj;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.filter = filterString(adj, sx);
    ctx.translate(W / 2, H / 2);
    ctx.rotate(S.angle * RAD);
    ctx.scale(sx * k, sy * k);
    ctx.translate(-(c.x + c.w / 2), -(c.y + c.h / 2));
    if (S.flipH || S.flipV) {
      ctx.translate(o.w / 2, o.h / 2);
      ctx.scale(S.flipH ? -1 : 1, S.flipV ? -1 : 1);
      ctx.translate(-o.w / 2, -o.h / 2);
    }
    drawOriented(ctx);
    ctx.restore();

    // temperature: a warm/cool wash over the picture
    const t = adj.temperature;
    if (t) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = Math.min(0.5, Math.abs(t) / 100 * 0.55);
      ctx.fillStyle = t > 0 ? '#ff8a2b' : '#3d7bff';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // the active recipe's tint
    const rec = G.Presets.get(S.filterId);
    if (rec && rec.tint) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = rec.tint.alpha || 0.1;
      ctx.fillStyle = rec.tint.color;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    if (adj.sharpen > 0.5) sharpen(ctx, W, H, adj.sharpen);

    if (adj.vignette > 0.5) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.28, W / 2, H / 2, Math.max(W, H) * 0.72);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,' + (adj.vignette / 100 * 0.85).toFixed(3) + ')');
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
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

  /* annotations live in output pixels of the document */
  function drawAnn(ctx, s) {
    if (!S.ann.length) return;
    ctx.save();
    ctx.scale(s, s);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const a of S.ann) {
      ctx.save();
      if (a.type === 'stroke') {
        if (!a.pts || a.pts.length < 2) { ctx.restore(); continue; }
        ctx.globalCompositeOperation = a.erase ? 'destination-out' : 'source-over';
        ctx.strokeStyle = a.color;
        ctx.lineWidth = a.width;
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
      } else if (a.type === 'rect' || a.type === 'ellipse') {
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
        ctx.font = (a.bold ? '700 ' : '400 ') + a.size + 'px ' + a.font;
        ctx.textAlign = a.align || 'right';
        ctx.textBaseline = 'top';
        ctx.direction = 'rtl';
        const lines = String(a.text).split('\n');
        let lh = a.size * 1.25;
        lines.forEach((line, i) => {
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

  function drawAll(ctx, W, H) {
    ctx.clearRect(0, 0, W, H);
    if (!S.img || !S.crop) return;
    drawBase(ctx, W, H);
    drawAnn(ctx, W / S.crop.w);
  }

  /* ---------- preview ---------- */
  const view = () => document.getElementById('view');
  let rafId = 0;

  function preview() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(drawPreview);
  }

  function drawPreview() {
    rafId = 0;
    const cv = view();
    if (!cv) return;
    if (!S.img) { cv.classList.add('hidden'); return; }
    cv.classList.remove('hidden');
    const { w: ow, h: oh } = outSize();
    const stage = document.getElementById('stage');
    const availW = Math.max(80, stage.clientWidth - 16);
    const availH = Math.max(80, stage.clientHeight - 16);
    const fit = Math.min(availW / ow, availH / oh);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(40, Math.round(ow * fit));
    const cssH = Math.max(40, Math.round(oh * fit));
    let pxW = Math.round(cssW * dpr), pxH = Math.round(cssH * dpr);
    const maxPx = 2000;
    if (Math.max(pxW, pxH) > maxPx) {
      const k = maxPx / Math.max(pxW, pxH);
      pxW = Math.round(pxW * k); pxH = Math.round(pxH * k);
    }
    if (cv.width !== pxW || cv.height !== pxH) { cv.width = pxW; cv.height = pxH; }
    cv.style.width = cssW + 'px';
    cv.style.height = cssH + 'px';
    S.viewScale = pxW / ow;
    const ctx = cv.getContext('2d');
    drawAll(ctx, pxW, pxH);
    if (G.UI && G.UI.afterRender) G.UI.afterRender();
  }

  /* ---------- export ---------- */
  async function toBlob(type, quality) {
    const { w, h } = outSize();
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    drawAll(ctx, w, h);
    return await new Promise((res, rej) => {
      try {
        cv.toBlob(b => b ? res({ blob: b, w, h }) : rej(new Error('toBlob failed')), type, quality);
      } catch (e) { rej(e); }
    });
  }

  function canvasOfSize(w, h) {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    return cv;
  }

  G.Render = { preview, drawPreview, drawAll, toBlob, canvasOfSize, filterString, coverFactor };
})(window);
