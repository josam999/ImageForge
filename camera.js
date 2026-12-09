/* ImageForge — camera with live filters (the Snapchat-style part).
   The preview is the real camera feed with the recipe's numbers applied live;
   the shot is taken through exactly the same numbers, then lands in the editor. */
(function (G) {
  'use strict';
  const { S } = G.Core;
  const P = G.Presets;
  const $ = G.$, $$ = G.$$;

  const Cam = G.Cam = {
    stream: null, facing: 'environment', recipeId: 'none',
    adj: Object.assign({}, P.ZERO), tint: null, overlay: null, isOpen: false
  };

  const video = () => document.getElementById('camVideo');

  function cssFilter(adj) {
    // same recipe, expressed as a CSS filter for the live feed
    const bright = (adj.brightness / 100) * (1 + adj.exposure / 150);
    return `brightness(${bright}) contrast(${adj.contrast}%) saturate(${adj.saturation}%)`
      + (adj.hue ? ` hue-rotate(${adj.hue}deg)` : '')
      + (adj.blur > 0.02 ? ` blur(${adj.blur * 0.5}px)` : '');
  }

  function applyLive() {
    const v = video();
    if (!v) return;
    v.style.filter = cssFilter(Cam.adj);
    const wrap = document.getElementById('camera');
    let ov = document.getElementById('camTint');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'camTint';
      ov.style.cssText = 'position:absolute;inset:0;pointer-events:none;mix-blend-mode:soft-light;z-index:1';
      wrap.insertBefore(ov, wrap.firstChild);
    }
    const t = Cam.adj.temperature;
    const parts = [];
    if (Cam.tint) parts.push(`linear-gradient(${Cam.tint.color}${Math.round((Cam.tint.alpha || .1) * 255).toString(16).padStart(2, '0')},${Cam.tint.color}${Math.round((Cam.tint.alpha || .1) * 255).toString(16).padStart(2, '0')})`);
    if (t) {
      const c = t > 0 ? '255,138,43' : '61,123,255';
      parts.push(`linear-gradient(rgba(${c},${Math.min(.55, Math.abs(t) / 100 * .55)}),rgba(${c},${Math.min(.55, Math.abs(t) / 100 * .55)}))`);
    }
    ov.style.background = parts.join(',') || 'transparent';
  }

  /* the shooting screen must cover what the phone actually shows, not what
     layout viewport says: browser bars shrink visualViewport and 100vh lies. */
  function fitCamera() {
    const el = document.getElementById('camera');
    if (!el || el.hidden) return;
    const vv = window.visualViewport;
    const h = Math.round(vv ? vv.height : window.innerHeight);
    const w = Math.round(vv ? vv.width : window.innerWidth);
    el.style.height = h + 'px';
    el.style.width = w + 'px';
    el.style.top = Math.round(vv ? vv.offsetTop : 0) + 'px';
    el.style.left = Math.round(vv ? vv.offsetLeft : 0) + 'px';
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    window.__camFit = { h, w, vvH: vv ? Math.round(vv.height) : null, iH: window.innerHeight,
      top: Math.round(vv ? vv.offsetTop : 0) };
  }
  Cam.fit = fitCamera;
  addEventListener('resize', fitCamera);
  addEventListener('orientationchange', () => setTimeout(fitCamera, 120));
  if (window.visualViewport) {
    visualViewport.addEventListener('resize', fitCamera);
    visualViewport.addEventListener('scroll', fitCamera);
  }

  Cam.open = async function () {
    const el = document.getElementById('camera');
    el.hidden = false;
    Cam.isOpen = true;
    document.body.classList.add('cam-open');
    fitCamera();
    buildChips();
    try {
      await startStream();
    } catch (e) {
      G.Core.toast('مش قادر أفتح الكاميرا. لازم تسمح للمتصفح بالكاميرا.', 3200);
      closeCam();
    }
  };

  async function startStream() {
    stopStream();
    const constraints = {
      audio: false,
      video: {
        facingMode: Cam.facing,
        // ask for a portrait frame so the phone does not hand back a wide one to crop
        width: { ideal: 1080 }, height: { ideal: 1920 }, aspectRatio: { ideal: 9 / 16 }
      }
    };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    Cam.stream = stream;
    const v = video();
    v.srcObject = stream;
    await v.play().catch(() => {});
    applyLive();
  }

  function stopStream() {
    if (Cam.stream) { Cam.stream.getTracks().forEach(t => t.stop()); Cam.stream = null; }
  }

  function closeCam() {
    stopStream();
    document.getElementById('camera').hidden = true;
    document.getElementById('camAdjust').hidden = true;
    document.body.classList.remove('cam-open');
    Cam.isOpen = false;
  }

  function buildChips() {
    const box = document.getElementById('camChips');
    const list = P.all();
    box.innerHTML = list.map(f => `<button class="chip ${Cam.recipeId === f.id ? 'on' : ''}" data-f="${f.id}">${f.name}</button>`).join('');
    box.querySelectorAll('.chip').forEach(c => c.onclick = () => {
      Cam.recipeId = c.dataset.f;
      const rec = P.get(Cam.recipeId);
      Cam.adj = Object.assign({}, P.ZERO, rec.adj);
      Cam.tint = rec.tint || null;
      box.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === c));
      applyLive();
    });
  }

  Cam.shoot = function () {
    const v = video();
    if (!v || !v.videoWidth) { G.Core.toast('الكاميرا لسه بتفتح'); return; }
    const w = v.videoWidth, h = v.videoHeight;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    // mirror the front camera the way the preview shows it
    if (Cam.facing === 'user') { ctx.translate(w, 0); ctx.scale(-1, 1); }
    ctx.filter = G.Render.filterString(Cam.adj, w / 1000);
    ctx.drawImage(v, 0, 0, w, h);
    ctx.filter = 'none';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const t = Cam.adj.temperature;
    if (t) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = Math.min(.5, Math.abs(t) / 100 * .55);
      ctx.fillStyle = t > 0 ? '#ff8a2b' : '#3d7bff';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    if (Cam.tint) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = Cam.tint.alpha || .1;
      ctx.fillStyle = Cam.tint.color;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    if (Cam.adj.vignette > .5) {
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .28, w / 2, h / 2, Math.max(w, h) * .72);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,' + (Cam.adj.vignette / 100 * .85) + ')');
      ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); ctx.restore();
    }
    closeCam();
    S.name = 'camera-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    G.Core.setImage(cv);
    G.Core.toast('الصورة جاهزة في المحرر');
  };

  Cam.toggleFacing = function () {
    Cam.facing = Cam.facing === 'environment' ? 'user' : 'environment';
    video().style.transform = Cam.facing === 'user' ? 'scaleX(-1)' : 'none';
    startStream().catch(() => G.Core.toast('مش قادر أبدّل الكاميرا'));
  };

  Cam.editPanel = function () {
    const box = document.getElementById('camAdjust');
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false;
    const a = Cam.adj;
    box.innerHTML = `<div class="panel-head"><span class="panel-title">تعديل الفلتر الحالي</span>
      <button class="panel-x" id="camAdjX">✕</button></div>
      ${row('سطوع', 'b', 40, 180, 1, a.brightness)}
      ${row('تباين', 'c', 40, 200, 1, a.contrast)}
      ${row('تشبع', 's', 0, 220, 1, a.saturation)}
      ${row('حرارة', 't', -100, 100, 1, a.temperature)}
      ${row('تظليل الأطراف', 'v', 0, 100, 1, a.vignette)}
      <div class="grid2" style="margin-top:8px">
        <button class="btn" id="camSaveFilter">احفظ كفلتر</button>
        <button class="btn ghost" id="camDone">تم</button>
      </div>`;
    box.querySelector('#camAdjX').onclick = () => box.hidden = true;
    box.querySelector('#camDone').onclick = () => box.hidden = true;
    const bind = (id, key) => {
      const el = box.querySelector('#c' + id);
      el.addEventListener('input', () => {
        Cam.adj[key] = parseFloat(el.value);
        box.querySelector('#c' + id + 'v').textContent = Math.round(el.value);
        applyLive();
      });
    };
    bind('b', 'brightness'); bind('c', 'contrast'); bind('s', 'saturation'); bind('t', 'temperature'); bind('v', 'vignette');
    box.querySelector('#camSaveFilter').onclick = () => {
      const nm = prompt('اسم الفلتر', 'فلتر كاميرا');
      if (!nm) return;
      const rec = P.add(nm.trim(), Cam.adj, Cam.tint);
      Cam.recipeId = rec.id;
      buildChips();
      G.Core.toast('الفلتر اتحفظ');
    };
  };

  function row(label, id, min, max, step, val) {
    return `<div class="row"><label class="lbl" for="c${id}">${label}<b id="c${id}v">${Math.round(val)}</b></label>
      <input type="range" id="c${id}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`;
  }

  Cam.close = closeCam;
})(window);
