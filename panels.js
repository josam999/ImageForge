/* ImageForge — the tool panels. Each panel writes into #panelBody. */
(function (G) {
  'use strict';
  const { S, oriented, outSize } = G.Core;
  const $ = G.$, $$ = G.$$;
  const P = G.Presets;

  const UI = G.UI = {
    panel: null,          // current panel id
    color: '#ff8a3d',
    brush: 8,
    shape: 'rect',
    font: 'system-ui',
    fontSize: 0.07,       // fraction of image height
    bold: true,
    align: 'right',
    shadow: true,
    erase: false,
    fill: false,
    retouch: 'clone',
    bgTol: 8,
    curve: 0,
    bgFeather: 2,
    selTool: 'rect',
    maskPaint: false,
    maskErase: false,
    selMode: 'replace',
    tolerance: 24,
    strength: 30,
    srcPoint: null,
    cloneOffset: null,
    pendingSource: false,
    opacity: 1,
    ratio: 'free',
    editingTextId: null
  };

  const body = () => document.getElementById('panelBody');

  function open(id, title, html) {
    UI.panel = id;
    const panel = document.getElementById('panel');
    const head = document.getElementById('panelHead');
    head.innerHTML = '<div class="panel-head"><span class="panel-title">' + title + '</span>' +
      '<div class="panel-acts">' +
      '<button class="panel-toggle" data-sheet-toggle="1" aria-label="تكبير أو تصغير النافذة" title="تكبير/تصغير">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M6 14l6-6 6 6"/></svg></button>' +
      '<button class="panel-x" data-close="1" aria-label="إغلاق">✕</button></div></div>';
    /* Which shape the panel takes is decided here, synchronously, before anything is
       measured. It used to be set inside the frame callback in buildRail, so whether a
       panel came out as a rail or a column depended on whether that frame landed before
       the measurement - two people opening the same panel could get two layouts. */
    document.body.dataset.rail = (!RAIL_SKIP[id] && !isPhone()) ? '1' : '0';
    body().innerHTML = html;
    /* a slider with no name is a slider a screen reader calls "slider". Every panel row
       already shows its label in a .lbl, so borrow that text as the accessible name. */
    [...body().querySelectorAll('input[type=range],select')].forEach((inp) => {
      if (inp.getAttribute('aria-label')) return;
      const row = inp.closest('.row,.group,.seg') || inp.parentElement;
      const lbl = row && row.querySelector('.lbl');
      const name = lbl ? lbl.textContent.replace(/[0-9٠-٩]+([.,][0-9٠-٩]+)?/g, '').trim() : '';
      if (name) inp.setAttribute('aria-label', name);
      else if (inp.id) inp.setAttribute('aria-label', inp.id);
    });
    panel.style.height = '';
    panel.hidden = false;
    document.body.classList.add('panel-open');
    $$('.tool').forEach(b => b.classList.toggle('on', b.dataset.tool === id));
    requestAnimationFrame(() => {
      // open at a comfortable height; dragging the grip can grow it to full
      const vh = Math.round(window.visualViewport ? window.visualViewport.height : window.innerHeight);
      const nat = panel.getBoundingClientRect().height;
      /* on a phone the sheet may not eat the photo: 54% leaves the canvas above it,
         and the stage reserves exactly this much (body.panel-open #stage). The
         short-landscape column is already bounded by the layout, so it is not capped. */
      const sideCol = !!(window.matchMedia && window.matchMedia('(max-width:819px) and (max-height:430px)').matches);
      const cap = sideCol ? Infinity : Math.round(vh * (isPhone() ? 0.54 : 0.62));
      const h = Math.min(nat, cap);
      if (nat > cap) panel.style.height = h + 'px';
      document.documentElement.style.setProperty('--panelh', h + 'px');
      G.Render.preview();
      if (G.Panels.buildRail) G.Panels.buildRail();
      if (G.Panels.markScroll) {
        G.Panels.markScroll();
        setTimeout(() => G.Panels.markScroll(), 150);
        /* and again once the font is in, because the sheet was sized before it arrived */
        if (G.Remeasure) {
          G.Remeasure.add(function resheet() {
            const pn = document.getElementById('panel');
            if (!pn || pn.hidden) return;
            /* the short-landscape column is bounded by the layout (top bar to tool strip),
               so it must not be capped like a sheet or it leaves usable room on the floor */
            const sideCol = !!(window.matchMedia && window.matchMedia('(max-width:819px) and (max-height:430px)').matches);
            const v = Math.round(window.visualViewport ? window.visualViewport.height : window.innerHeight);
            const c = sideCol ? Infinity : Math.round(v * (isPhone() ? 0.54 : 0.62));
            const n = pn.getBoundingClientRect().height;
            if (n > c) pn.style.height = c + 'px';
            document.documentElement.style.setProperty('--panelh', Math.min(n, c) + 'px');
            G.Render.preview();
            if (G.Panels.markScroll) G.Panels.markScroll();
          });
          G.Remeasure.run();
        }
      }
    });
    const x = head.querySelector('[data-close]');
    if (x) x.onclick = close;
    const tg = head.querySelector('[data-sheet-toggle]');
    if (tg) tg.onclick = () => G.Panels.toggleSheet();
    wireSheetDrag();
    return body();
  }

  function close() {
    const panel = document.getElementById('panel');
    panel.hidden = true;
    delete document.body.dataset.rail;
    panel.style.height = '';
    document.body.classList.remove('panel-open');
    document.documentElement.style.setProperty('--panelh', '0px');
    UI.panel = null;
    $$('.tool').forEach(b => b.classList.remove('on'));
    if (G.Tools) G.Tools.stopCrop();
    G.Render.preview();
  }

  /* ---- draggable bottom sheet ------------------------------------------
     The whole header row is the grab target (not just the thin bar), it takes
     touch events directly so the page cannot steal the gesture, and the
     chevron next to the title toggles half <-> full for anyone who would
     rather tap than drag. */
  G.Panels = G.Panels || {};   // the rest of this file fills it in at the end
  /* Below 820px the panel is a bottom sheet that the stage makes room for, so the
     photo is never behind the controls. The circle rail is a wide-screen affordance
     only: on a phone it sat over the corner of the photo being edited. */
  const PHONE_Q = '(max-width:819px)';
  const isPhone = () => !!(window.matchMedia && window.matchMedia(PHONE_Q).matches);
  const SHEET_HALF = 0.5, SHEET_FULL = 0.88;
  const vph = () => Math.round(window.visualViewport ? window.visualViewport.height : window.innerHeight);

  function sheetSet(frac) {
    const panel = document.getElementById('panel');
    if (!panel || panel.hidden) return;
    /* dragging to full on a phone would hide the photo entirely; cap it there */
    const h = Math.round(vph() * (isPhone() ? Math.min(frac, 0.6) : frac));
    panel.style.height = h + 'px';
    document.documentElement.style.setProperty('--panelh', h + 'px');
    panel.dataset.sheet = frac >= 0.7 ? 'full' : 'half';
    G.Render.preview();
  }
  /* A panel taller than the room it has scrolls, and a touch scrollbar only shows while a
     finger is moving, so a last row of buttons could sit unseen. Flag it and the sheet
     wears a soft edge that says there is more. */
  G.Panels.markScroll = function () {
    const panel = document.getElementById('panel');
    const b = document.getElementById('panelBody');
    if (!panel || !b) return;
    const atBottom = b.scrollTop + b.clientHeight >= b.scrollHeight - 4;
    panel.classList.toggle('scroll-hint', b.scrollHeight > b.clientHeight + 4 && !atBottom);
    if (b.dataset.scrollWired) return;
    b.dataset.scrollWired = '1';
    /* the Arabic webfont lands after the panel is measured, which makes every label a
       little taller: without this the content grew into the panel with nothing to say so */
    if (G.Remeasure) G.Remeasure.add(() => { if (G.Panels.markScroll) G.Panels.markScroll(); });
    /* the hint follows the scroll, and follows the layout when a panel grows after it opens */
    const repaint = () => { G.Panels.markScroll(); };
    b.addEventListener('scroll', repaint, { passive: true });
    /* a finger drag repaints the hint even where the browser defers the scroll event */
    b.addEventListener('touchmove', repaint, { passive: true });
    b.addEventListener('wheel', repaint, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => { G.Panels.markScroll(); }).observe(b);
    }
  };
  G.Panels.sheetSet = sheetSet;
  G.Panels.toggleSheet = function () {
    const panel = document.getElementById('panel');
    if (!panel || panel.hidden) return;
    const cur = panel.getBoundingClientRect().height;
    sheetSet(cur < vph() * 0.7 ? SHEET_FULL : SHEET_HALF);
  };

  let sheetWired = false;
  function wireSheetDrag() {
    if (sheetWired) return;
    const panel = document.getElementById('panel');
    if (!panel) return;
    sheetWired = true;
    const desktop = () => window.matchMedia('(min-width:900px)').matches;
    const grabTarget = (el) => !!(el && el.closest && el.closest('.panel-grip, .panel-head') && !el.closest('button'));
    let dragging = false, moved = false, startY = 0, startH = 0, lastH = 0;

    const begin = (y) => {
      const panelH = panel.getBoundingClientRect().height;
      dragging = true; moved = false; startY = y; startH = panelH; lastH = panelH;
      panel.classList.add('dragging');
      const head = panel.querySelector('.panel-head');
      if (head) head.classList.add('dragging');
    };
    const move = (y, ev) => {
      if (!dragging) return;
      const dy = startY - y;
      if (!moved && Math.abs(dy) < 8) return;   // a tap on the title is not a drag
      moved = true;
      const h = Math.min(vph() * 0.94, Math.max(120, startH + dy));
      lastH = h;
      panel.style.height = Math.round(h) + 'px';
      document.documentElement.style.setProperty('--panelh', Math.round(h) + 'px');
      if (ev && ev.cancelable) ev.preventDefault();
    };
    const end = () => {
      if (!dragging) return;
      dragging = false;
      panel.classList.remove('dragging');
      const head = panel.querySelector('.panel-head');
      if (head) head.classList.remove('dragging');
      if (!moved) return;
      const v = vph();
      if (lastH < v * 0.28) { G.Panels.close(); return; }
      const half = v * SHEET_HALF, full = v * SHEET_FULL;
      sheetSet((Math.abs(lastH - half) <= Math.abs(lastH - full) ? half : full) / v);
    };

    // touch first: this is what a thumb on a phone produces
    panel.addEventListener('touchstart', (e) => {
      if (panel.hidden || desktop() || e.touches.length !== 1) return;
      if (!grabTarget(e.target)) return;
      begin(e.touches[0].clientY);
    }, { passive: true });
    panel.addEventListener('touchmove', (e) => {
      if (!dragging || e.touches.length !== 1) return;
      move(e.touches[0].clientY, e);
    }, { passive: false });
    panel.addEventListener('touchend', end);
    panel.addEventListener('touchcancel', end);

    /* A vertical thumb drag that starts on a slider does nothing in Chrome: the
       range input swallows the gesture, so the panel never scrolls and the lower
       controls (13 sliders in تعديل الألوان) are unreachable. Scroll the panel by
       hand for vertical drags that start on a slider; leave horizontal drags alone
       so the slider itself still works. */
    let bodyScroll = null;
    const bodyEl = () => document.getElementById('panelBody');
    panel.addEventListener('touchstart', (e) => {
      const t = e.target;
      if (!t || !t.closest || !t.closest('#panelBody input[type=range]')) return;
      if (e.touches.length !== 1) return;
      bodyScroll = { y: e.touches[0].clientY, x: e.touches[0].clientX,
        top: bodyEl().scrollTop, axis: null };
    }, { passive: true });
    panel.addEventListener('touchmove', (e) => {
      if (!bodyScroll || e.touches.length !== 1) return;
      const dy = bodyScroll.y - e.touches[0].clientY;
      const dx = e.touches[0].clientX - bodyScroll.x;
      if (!bodyScroll.axis) {
        if (Math.abs(dy) < 10 && Math.abs(dx) < 10) return;
        bodyScroll.axis = Math.abs(dy) > Math.abs(dx) * 1.2 ? 'y' : 'x';
      }
      if (bodyScroll.axis !== 'y') return;
      if (e.cancelable) e.preventDefault();
      bodyEl().scrollTop = bodyScroll.top + dy;
    }, { passive: false });
    const endBodyScroll = () => { bodyScroll = null; };
    panel.addEventListener('touchend', endBodyScroll);
    panel.addEventListener('touchcancel', endBodyScroll);

    // mouse, for the desktop-sized window
    panel.addEventListener('mousedown', (e) => {
      if (panel.hidden || desktop() || e.button !== 0) return;
      if (!grabTarget(e.target)) return;
      begin(e.clientY);
      const onMove = (ev) => move(ev.clientY, ev);
      const onUp = () => { end(); window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }
  G.Panels.wireSheetDrag = wireSheetDrag;

  function slider(label, key, min, max, step, val, onInput, fmt) {
    const id = 'sl_' + key;
    const show = fmt ? fmt(val) : Math.round(val);
    return '<div class="row"><label class="lbl" for="' + id + '">' + label +
      '<b id="' + id + '_v">' + show + '</b></label>' +
      '<input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"></div>';
  }

  function bindSlider(key, onInput, fmt) {
    const el = document.getElementById('sl_' + key);
    if (!el) return;
    el.addEventListener('input', () => {
      const v = parseFloat(el.value);
      document.getElementById('sl_' + key + '_v').textContent = fmt ? fmt(v) : Math.round(v);
      onInput(v, false);
    });
    el.addEventListener('change', () => onInput(parseFloat(el.value), true));
  }

  /* ---------------- crop ---------------- */
  function cropPanel() {
    const h = open('crop', 'قص', `
      <div class="seg" id="ratioSeg">
        ${[['free', 'حر'], ['orig', 'الأصلي'], ['1:1', '١:١'], ['4:5', '٤:٥'], ['16:9', '١٦:٩'], ['9:16', '٩:١٦']]
        .map(([k, n]) => `<button data-r="${k}" class="${UI.ratio === k ? 'on' : ''}">${n}</button>`).join('')}
      </div>
      <div class="grid3" style="margin-top:10px">
        <button class="ctl" id="cropRotL"><svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>لف شمال</button>
        <button class="ctl" id="cropRotR"><svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></svg>لف يمين</button>
        <button class="ctl" id="cropReset"><svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>الكل</button>
      </div>
      <div class="grid2" style="margin-top:8px">
        <button class="btn" id="cropApply">تطبيق القص</button>
        <button class="btn ghost" id="cropCancel">إلغاء</button>
      </div>`);
    G.Tools.startCrop();
    h.querySelectorAll('#ratioSeg button').forEach(b => b.onclick = () => {
      UI.ratio = b.dataset.r;
      h.querySelectorAll('#ratioSeg button').forEach(x => x.classList.toggle('on', x === b));
      G.Tools.applyRatio(UI.ratio);
    });
    h.querySelector('#cropRotL').onclick = () => G.Tools.rotateQuarter(-1);
    h.querySelector('#cropRotR').onclick = () => G.Tools.rotateQuarter(1);
    h.querySelector('#cropReset').onclick = () => { G.Core.resetCrop(); G.Tools.refreshCrop(); G.Render.preview(); };
    h.querySelector('#cropApply').onclick = () => { G.Tools.commitCrop(); close(); };
    h.querySelector('#cropCancel').onclick = () => { G.Tools.cancelCrop(); close(); };
  }

  /* ---------------- straighten ---------------- */
  function straightenPanel() {
    const h = open('straighten', 'استقامة وتدوير', `
      ${slider('زاوية', 'angle', -45, 45, 0.1, S.angle, v => v.toFixed(1) + '°')}
      <div class="grid4" style="margin-top:6px">
        <button class="ctl" id="rotL"><svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>لف شمال</button>
        <button class="ctl" id="rotR"><svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></svg>لف يمين</button>
        <button class="ctl ${S.flipH ? 'on' : ''}" id="flipH"><svg viewBox="0 0 24 24"><path d="M12 3v18"/><path d="M9 7 4 12l5 5z"/><path d="m15 7 5 5-5 5z"/></svg>قلب أفقي</button>
        <button class="ctl ${S.flipV ? 'on' : ''}" id="flipV"><svg viewBox="0 0 24 24"><path d="M3 12h18"/><path d="M7 9 12 4l5 5z"/><path d="m7 15 5 5 5-5z"/></svg>قلب رأسي</button>
      </div>
      <p class="hint">الميل هنا بيكبّر الصورة تلقائي شوية عشان ما يبانش فراغ في الأطراف. اسحب الشريط أو استخدم الأزرار.</p>`);
    bindSlider('angle', (v, done) => { S.angle = v; G.Render.preview(); if (done) G.Core.push(); }, v => v.toFixed(1) + '°');
    h.querySelector('#rotL').onclick = () => G.Tools.rotateQuarter(-1);
    h.querySelector('#rotR').onclick = () => G.Tools.rotateQuarter(1);
    h.querySelector('#flipH').onclick = (e) => { G.Core.flipCrop('h'); S.flipH = !S.flipH; e.currentTarget.classList.toggle('on', S.flipH); G.Core.push(); G.Render.preview(); };
    h.querySelector('#flipV').onclick = (e) => { G.Core.flipCrop('v'); S.flipV = !S.flipV; e.currentTarget.classList.toggle('on', S.flipV); G.Core.push(); G.Render.preview(); };
  }

  /* ---------------- resize ---------------- */
  function resizePanel() {
    const { w, h } = outSize();
    const html = open('resize', 'حجم الصورة', `
      <div class="row"><span class="lbl">العرض</span><input class="num" id="rw" type="number" value="${w}" inputmode="numeric"></div>
      <div class="row"><span class="lbl">الطول</span><input class="num" id="rh" type="number" value="${h}" inputmode="numeric"></div>
      <div class="row"><label class="lbl" for="lock"><b>حافظ على النسبة</b></label><input type="checkbox" id="lock" checked style="width:22px;height:22px"></div>
      <div class="grid3" style="margin-top:8px">
        <button class="ctl" data-p="0.5">٥٠٪</button>
        <button class="ctl" data-p="0.75">٧٥٪</button>
        <button class="ctl" data-p="1">الأصلي</button>
      </div>
      <div class="grid3" style="margin-top:8px">
        <button class="ctl" data-w="1080">1080</button>
        <button class="ctl" data-w="2048">2048</button>
        <button class="ctl" data-w="4096">4096</button>
      </div>`);
    const rw = html.querySelector('#rw'), rh = html.querySelector('#rh'), lock = html.querySelector('#lock');
    const natural = { w: Math.round(S.crop.w), h: Math.round(S.crop.h) };
    const setSize = (nw, nh) => {
      S.resize = { w: Math.max(1, Math.round(nw)), h: Math.max(1, Math.round(nh)) };
      rw.value = S.resize.w; rh.value = S.resize.h;
      G.Render.preview();
    };
    rw.oninput = () => { const v = +rw.value; if (!v) return; lock.checked ? setSize(v, v * natural.h / natural.w) : setSize(v, +rh.value || natural.h); };
    rh.oninput = () => { const v = +rh.value; if (!v) return; lock.checked ? setSize(v * natural.w / natural.h, v) : setSize(+rw.value || natural.w, v); };
    rw.onchange = rh.onchange = () => G.Core.push();
    html.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { setSize(natural.w * +b.dataset.p, natural.h * +b.dataset.p); G.Core.push(); });
    html.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { setSize(+b.dataset.w, +b.dataset.w * natural.h / natural.w); G.Core.push(); });
  }

  /* ---------------- adjustments ---------------- */
  function levelsOf(a) {
    if (!a.levels) a.levels = { black: 0, white: 255, gamma: 1 };
    return a.levels;
  }

  function adjustPanel() {
    const a = S.adj;
    const lv = levelsOf(a);
    const html = open('adjust', 'تعديل الألوان', `
      <p class="hint">منحنيات (Curves) — دوس على الخط تضيف نقطة، اسحبها تظبط، ودوس مرتين تشيلها</p>
      <div class="curve-wrap" id="curveWrap"></div>
      <div class="group" data-cap="مستويات">
        ${slider('أسود', 'lvblack', 0, 254, 1, lv.black)}
        ${slider('أبيض', 'lvwhite', 1, 255, 1, lv.white)}
        ${slider('جاما', 'lvgamma', 10, 300, 1, Math.round(lv.gamma * 100), null, v => (v / 100).toFixed(2))}
      </div>
      <div class="group" data-cap="ضوء">
        ${slider('سطوع', 'brightness', 30, 180, 1, a.brightness)}
        ${slider('تباين', 'contrast', 30, 200, 1, a.contrast)}
        ${slider('تعريض', 'exposure', -100, 100, 1, a.exposure)}
        ${slider('إضاءات', 'highlights', -100, 100, 1, a.highlights || 0)}
        ${slider('ظلال', 'shadows', -100, 100, 1, a.shadows || 0)}
      </div>
      <div class="group" data-cap="لون">
        ${slider('تشبع', 'saturation', 0, 220, 1, a.saturation)}
        ${slider('حيوية', 'vibrance', -100, 100, 1, a.vibrance || 0)}
        ${slider('حرارة', 'temperature', -100, 100, 1, a.temperature)}
        ${slider('صَبغة', 'tint', -100, 100, 1, a.tint || 0)}
        ${slider('تدرّج لوني', 'hue', -180, 180, 1, a.hue)}
      </div>
      <div class="group" data-cap="تأثيرات">
        ${slider('تظليل الأطراف', 'vignette', 0, 100, 1, a.vignette)}
      </div>
      <div class="grid2" style="margin-top:10px">
        <button class="btn ghost" id="adjReset">تصفير</button>
        <button class="btn" id="adjSaveFilter">احفظ كفلتر</button>
      </div>`);
    ['brightness', 'contrast', 'exposure', 'saturation', 'temperature', 'hue', 'vignette',
     'highlights', 'shadows', 'vibrance', 'tint'].forEach(k => {
      bindSlider(k, (v, done) => { S.adj[k] = v; G.Render.preview(); if (done) G.Core.push(); });
    });
    bindSlider('lvblack', (v, done) => { lv.black = Math.min(v, lv.white - 1); G.Render.preview(); if (done) G.Core.push(); });
    bindSlider('lvwhite', (v, done) => { lv.white = Math.max(v, lv.black + 1); G.Render.preview(); if (done) G.Core.push(); });
    bindSlider('lvgamma', (v, done) => { lv.gamma = v / 100; G.Render.preview(); if (done) G.Core.push(); });
    curveEditor(html.querySelector('#curveWrap'));
    html.querySelector('#adjReset').onclick = () => {
      const keepBlur = S.adj.blur, keepSharp = S.adj.sharpen;
      S.adj = Object.assign({}, P.ZERO, { blur: keepBlur, sharpen: keepSharp });
      S.adj.levels = { black: 0, white: 255, gamma: 1 };
      S.adj.curve = [[0, 0], [255, 255]];
      S.filterId = 'none'; G.Core.push(); G.Render.preview(); adjustPanel();
    };
    html.querySelector('#adjSaveFilter').onclick = () => saveAsFilter();
  }

  /* draggable tone curve: tap to add a point, drag to bend, double-tap to remove */
  function curveEditor(host) {
    if (!host) return;
    if (!S.adj.curve || S.adj.curve.length < 2) S.adj.curve = [[0, 0], [255, 255]];
    const W = 300, H = 150;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    cv.className = 'curve';
    host.appendChild(cv);
    const ctx = cv.getContext('2d');
    let act = -1;

    const sample = (pts, x) => {
      const p = pts.slice().sort((u, v) => u[0] - v[0]);
      if (x <= p[0][0]) return p[0][1];
      for (let i = 0; i < p.length - 1; i++) {
        if (x >= p[i][0] && x <= p[i + 1][0]) {
          const t = (x - p[i][0]) / Math.max(1, p[i + 1][0] - p[i][0]);
          return p[i][1] + (p[i + 1][1] - p[i][1]) * t;
        }
      }
      return p[p.length - 1][1];
    };

    function draw() {
      const pts = S.adj.curve;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,.035)';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(255,255,255,.10)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath(); ctx.moveTo(W * i / 4, 0); ctx.lineTo(W * i / 4, H); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, H * i / 4); ctx.lineTo(W, H * i / 4); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,.25)';
      ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(W, 0); ctx.stroke();
      ctx.beginPath();
      for (let x = 0; x <= W; x++) {
        const v = sample(pts, x / W * 255);
        const y = H - (v / 255) * H;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#ff8a3d';
      ctx.lineWidth = 2;
      ctx.stroke();
      pts.forEach(p => {
        ctx.beginPath();
        ctx.arc(p[0] / 255 * W, H - p[1] / 255 * H, 7, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.strokeStyle = '#ff8a3d';
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    }

    const toCurve = (ev) => {
      const r = cv.getBoundingClientRect();
      const x = clamp((ev.clientX - r.left) / r.width * 255, 0, 255);
      const y = clamp((1 - (ev.clientY - r.top) / r.height) * 255, 0, 255);
      return { x, y };
    };

    cv.addEventListener('pointerdown', (ev) => {
      const p = toCurve(ev);
      const pts = S.adj.curve;
      let best = -1, bestD = 1e9;
      pts.forEach((q, i) => {
        const d = Math.hypot(q[0] - p.x, q[1] - p.y);
        if (d < bestD) { bestD = d; best = i; }
      });
      if (bestD < 26) {
        if (ev.detail > 1 || (cv._lastTap && Date.now() - cv._lastTap < 320 && cv._lastIdx === best)) {
          if (best !== 0 && best !== pts.length - 1) {
            pts.splice(best, 1);
            cv._lastTap = 0;
            draw(); G.Render.preview(); G.Core.push();
            return;
          }
        }
        cv._lastTap = Date.now(); cv._lastIdx = best;
        act = best;
      } else {
        pts.push([p.x, p.y]);
        pts.sort((u, v) => u[0] - v[0]);
        act = pts.findIndex(q => q[0] === p.x && q[1] === p.y);
        draw(); G.Render.preview();
      }
      cv.setPointerCapture(ev.pointerId);
      ev.preventDefault();
    });
    cv.addEventListener('pointermove', (ev) => {
      if (act < 0) return;
      const p = toCurve(ev);
      const pts = S.adj.curve;
      const isEnd = act === 0 || act === pts.length - 1;
      pts[act] = [isEnd ? pts[act][0] : clamp(p.x, 1, 254), p.y];
      draw(); G.Render.preview();
      ev.preventDefault();
    });
    const up = () => { if (act >= 0) { act = -1; G.Core.push(); } };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    /* the state sync after undo/redo repaints this canvas instead of rebuilding the panel */
    G.Panels.redrawCurve = () => { act = -1; draw(); };
    draw();
  }

  /* ---------------- one-tap auto enhance ----------------
     Reads the picture as it is before any colour work (histogram of the layers
     only), then writes plain numbers into the same knobs the تعديل panel shows:
     black/white points, gamma, temperature, saturation, contrast and a shadow
     lift. Every candidate is measured on the histogram before it is applied, so
     the result can brighten a dark photo but can never darken or blow up a good
     one. Nothing new is invented — every value stays visible and editable. */
  function autoEnhance() {
    if (!S.img) return { ok: false, why: 'افتح صورة الأول' };
    const { w, h } = outSize();
    const W = 260, H = Math.max(24, Math.round(260 * h / Math.max(1, w)));
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    G.Render.compositeLayers(ctx, W, H);
    let d;
    try { d = ctx.getImageData(0, 0, W, H).data; } catch (e) { return { ok: false, why: 'مش قادر أقرا الصورة' }; }
    const hist = new Float64Array(256);
    let n = 0, sr = 0, sb = 0, chroma = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 24) continue;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      hist[Math.round(0.299 * r + 0.587 * g + 0.114 * b)]++;
      sr += r; sb += b; n++;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx > 0) chroma += (mx - mn) / mx;
    }
    if (n < 200) return { ok: false, why: 'الصورة مفيهاش بكسلات كفاية' };
    const at = (frac) => {
      const target = frac * n;
      let acc = 0;
      for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= target) return v; }
      return 255;
    };
    const stats = (black, white, gamma) => {
      let sum = 0, sum2 = 0;
      const span = Math.max(1, white - black);
      for (let v = 0; v < 256; v++) {
        if (!hist[v]) continue;
        let t = (v - black) / span;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const o = Math.pow(t, 1 / gamma) * 255;
        sum += o * hist[v]; sum2 += o * o * hist[v];
      }
      const m = sum / n;
      return { mean: m, std: Math.sqrt(Math.max(0, sum2 / n - m * m)) };
    };
    const before = stats(0, 255, 1);
    const black0 = clamp(at(0.004), 0, 60);
    const white0 = clamp(at(0.996), 196, 255);
    const maxStd = Math.max(before.std * 1.26, before.std + 4);
    const targetMean = before.mean + 0.55 * (128 - before.mean);
    let best = null;
    [1, 0.85, 0.7, 0.55, 0.4, 0.25].forEach((k) => {
      const b = Math.round(black0 * k);
      const w2 = 255 - Math.round((255 - white0) * k);
      if (w2 - b < 24) return;
      /* gamma is chosen from the mean, not the median: a skewed histogram (a big
         dark table, a bright wall) would otherwise drag the whole photo down */
      const flat = stats(b, w2, 1);
      const g = clamp(Math.round(Math.log(clamp(flat.mean / 255, 0.05, 0.95)) /
        Math.log(clamp(targetMean, 8, 247) / 255) * 100) / 100, 0.7, 1.6);
      const sim = stats(b, w2, g);
      const score = Math.abs(sim.mean - targetMean) + Math.max(0, sim.std - maxStd) * 2.5;
      if (!best || score < best.score) best = { b, w: w2, g, sim, score };
    });
    if (!best) return { ok: false, why: 'الصورة متوازنة أصلاً' };
    const temperature = clamp(Math.round((sb - sr) / n * 0.45), -24, 24);
    const ch = chroma / n;
    const saturation = clamp(Math.round(100 + (0.24 - ch) * 110), 98, 120);
    const contrast = best.sim.std < before.std * 1.08 ? 104 : 100;
    const shadows = best.b > 28 ? clamp(Math.round((best.b - 28) * 0.3), 0, 14) : 0;
    S.adj.levels = { black: best.b, white: best.w, gamma: best.g };
    S.adj.temperature = temperature;
    S.adj.saturation = saturation;
    S.adj.contrast = contrast;
    S.adj.shadows = shadows;
    G.Core.push();
    G.Render.preview();
    return { ok: true, black: best.b, white: best.w, gamma: best.g, temperature, saturation, contrast, shadows,
      before: { mean: Math.round(before.mean), std: Math.round(before.std) },
      after: { mean: Math.round(best.sim.mean), std: Math.round(best.sim.std) } };
  }

  /* ---------------- detail (blur / sharpen) ---------------- */
  function detailPanel() {
    const html = open('detail', 'تنعيم وحدة', `
      ${slider('تنعيم', 'blur', 0, 12, 0.1, S.adj.blur, v => v.toFixed(1))}
      ${slider('حدة', 'sharpen', 0, 100, 1, S.adj.sharpen)}
      <p class="hint">الحدة بتتحسب على البكسل وقت العرض والتصدير، فبتاخد لحظة على الصور الكبيرة.</p>
      <div class="grid2" style="margin-top:10px"><button class="btn ghost" id="detReset">تصفير</button></div>`);
    bindSlider('blur', (v, done) => { S.adj.blur = v; G.Render.preview(); if (done) G.Core.push(); }, v => v.toFixed(1));
    bindSlider('sharpen', (v, done) => { S.adj.sharpen = v; G.Render.preview(); if (done) G.Core.push(); });
    html.querySelector('#detReset').onclick = () => { S.adj.blur = 0; S.adj.sharpen = 0; G.Core.push(); G.Render.preview(); detailPanel(); };
  }

  /* ---------------- filters ---------------- */
  function filtersPanel() {
    const list = P.all();
    const html = open('filters', 'فلاتر', `
      <div class="chips" id="fchips">
        ${list.map(f => `<button class="chip ${S.filterId === f.id ? 'on' : ''}" data-f="${f.id}">${f.name}${f.builtin === false || !f.builtin ? '' : ''}</button>`).join('')}
      </div>
      <div class="grid3" style="margin-top:6px">
        <button class="ctl" id="fNew"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>فلتر جديد</button>
        <button class="ctl" id="fEdit"><svg viewBox="0 0 24 24"><path d="M4 20h4l10-10-4-4L4 16z"/></svg>عدّل</button>
        <button class="ctl" id="fDel"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>امسح</button>
      </div>
      <div id="fEditor"></div>`);
    const activeChip = html.querySelector('#fchips .chip.on');
    if (activeChip) activeChip.scrollIntoView({ block: 'nearest', inline: 'center' });
    html.querySelectorAll('#fchips .chip').forEach(c => c.onclick = () => {
      applyFilter(c.dataset.f);
      html.querySelectorAll('#fchips .chip').forEach(x => x.classList.toggle('on', x === c));
    });
    html.querySelector('#fNew').onclick = () => editFilter(null);
    html.querySelector('#fEdit').onclick = () => {
      const rec = P.get(S.filterId);
      if (rec.builtin !== false && rec.builtin !== undefined) {
        // editing a built-in starts from its numbers but saves a new recipe
        editFilter(null, rec);
      } else editFilter(rec);
    };
    html.querySelector('#fDel').onclick = () => {
      const rec = P.get(S.filterId);
      if (!rec || rec.builtin) { G.Core.toast('الفلاتر الجاهزة ما بتتمسحش'); return; }
      P.remove(rec.id);
      S.filterId = 'none'; G.Render.preview(); filtersPanel();
      G.Core.toast('اتمسح');
    };
  }

  function applyFilter(id) {
    const rec = P.get(id);
    S.filterId = id;
    const keepBlur = S.adj.blur, keepSharp = S.adj.sharpen;
    S.adj = Object.assign({}, P.ZERO, rec.adj);
    if (rec.adj.blur === 0) S.adj.blur = keepBlur;
    if (rec.adj.sharpen === 0) S.adj.sharpen = keepSharp;
    G.Core.push();
    G.Render.preview();
  }

  function editFilter(rec, fromBuiltin) {
    const base = rec ? rec.adj : (fromBuiltin ? fromBuiltin.adj : S.adj);
    const name = rec ? rec.name : (fromBuiltin ? fromBuiltin.name + ' (نسختي)' : 'فلتر جديد');
    const box = document.getElementById('fEditor');
    if (!box) return;
    box.innerHTML = `<div class="row"><input class="num" id="fName" value="${name.replace(/"/g, '&quot;')}" style="text-align:right;padding:9px 10px"></div>
      ${slider('سطوع', 'fb', 30, 180, 1, base.brightness)}
      ${slider('تباين', 'fc', 30, 200, 1, base.contrast)}
      ${slider('تشبع', 'fs', 0, 220, 1, base.saturation)}
      ${slider('حرارة', 'ft', -100, 100, 1, base.temperature)}
      ${slider('تنعيم', 'fl', 0, 8, 0.1, base.blur, v => v.toFixed(1))}
      ${slider('حدة', 'fsh', 0, 100, 1, base.sharpen)}
      <div class="grid2" style="margin-top:8px">
        <button class="btn" id="fSave">احفظ الفلتر</button>
        <button class="btn ghost" id="fCancel">إلغاء</button>
      </div>`;
    const draft = Object.assign({}, P.ZERO, base);
    const live = () => {
      S.adj = Object.assign({}, draft);
      G.Render.preview();
    };
    bindSlider('fb', v => { draft.brightness = v; live(); });
    bindSlider('fc', v => { draft.contrast = v; live(); });
    bindSlider('fs', v => { draft.saturation = v; live(); });
    bindSlider('ft', v => { draft.temperature = v; live(); });
    bindSlider('fl', v => { draft.blur = v; live(); }, v => v.toFixed(1));
    bindSlider('fsh', v => { draft.sharpen = v; live(); });
    box.querySelector('#fCancel').onclick = () => { box.innerHTML = ''; G.Render.preview(); filtersPanel(); };
    box.querySelector('#fSave').onclick = () => {
      const nm = (box.querySelector('#fName').value || '').trim() || 'فلتر';
      const saved = rec ? P.update(rec.id, { name: nm, adj: draft }) : P.add(nm, draft, null);
      S.filterId = saved.id;
      G.Core.push();
      /* the browser can refuse to store (private mode, full quota). Say so instead of
         promising a save that will be gone after a reload; it stays for this session. */
      G.Core.toast(saved.saved === false
        ? 'الفلتر شغال دلوقتي، بس المتصفح رافض يحفظه. هيفضل لحد ما تقفل الصفحة'
        : 'الفلتر اتحفظ', saved.saved === false ? 3600 : 1900, saved.saved === false ? 3 : 1);
      filtersPanel();
    };
  }

  function saveAsFilter() {
    const nm = prompt('اسم الفلتر', 'فلتر ' + new Date().toLocaleDateString('ar-EG'));
    if (!nm) return;
    const rec = P.add(nm.trim(), S.adj, null);
    S.filterId = rec.id;
    G.Core.toast(rec.saved === false
      ? 'الفلتر شغال دلوقتي، بس المتصفح رافض يحفظه. هيفضل لحد ما تقفل الصفحة'
      : 'اتحفظ في الفلاتر', rec.saved === false ? 3600 : 1900, rec.saved === false ? 3 : 1);
    if (UI.panel === 'filters') filtersPanel();
  }

  /* ---------------- text ---------------- */
  /* a long line at the default size runs off both edges of the photo; fit it first */
  function fitTextSize(txt, size) {
    const box = outSize();
    const probe = document.createElement('canvas').getContext('2d');
    probe.font = (UI.bold ? '700 ' : '400 ') + Math.round(size) + 'px ' + (UI.font || 'system-ui');
    const tw = probe.measureText(txt).width;
    const max = box.w * 0.86;
    if (tw > max && tw > 0) return Math.max(8, Math.round(size * max / tw));
    return Math.round(size);
  }

  /* A line that grows as it is typed has to keep fitting the photo. The size was
     fitted once, on the first letter, so a sentence typed afterwards ran off the
     edge of the picture and was cut there, in the preview and in the saved file.
     Fit the size to the width again, then keep the line inside the frame. */
  function fitAnnText(a) {
    if (!a || a.type !== 'text') return;
    const box = S.crop || outSize();
    const base = a.baseSize || a.size;
    a.baseSize = base;
    const font = (a.bold ? '700 ' : '400 ') + Math.round(base) + 'px ' + G.Core.normFont(a.font);
    const probe = document.createElement('canvas').getContext('2d');
    probe.font = font;
    probe.direction = 'rtl';
    const text = String(a.text == null ? '' : a.text);
    const tw = probe.measureText(text).width;
    const max = box.w * 0.86;
    a.size = (tw > max && tw > 0) ? Math.max(8, base * max / tw) : base;
    probe.font = (a.bold ? '700 ' : '400 ') + Math.round(a.size) + 'px ' + G.Core.normFont(a.font);
    const w = probe.measureText(text).width;
    if (!(w > 0) || w >= box.w) return;
    if (a.align === 'center') a.x = Math.min(Math.max(a.x, w / 2), box.w - w / 2);
    else if (a.align === 'left') a.x = Math.min(Math.max(a.x, 0), box.w - w);
    else a.x = Math.min(Math.max(a.x, w), box.w);
  }
  G.Panels = G.Panels || {};
  G.Panels.fitAnnText = fitAnnText;

  /* A canvas that draws before a web font has arrived silently uses the fallback,
     and the size fitted at that moment stays wrong. After the fonts load, re-fit
     every line so nothing sits in the wrong width. */
  G.Panels.refitText = function () {
    const S2 = G.Core.S;
    if (!S2 || !Array.isArray(S2.ann)) return;
    let touched = false;
    for (const a of S2.ann) {
      if (a && a.type === 'text') { a.font = G.Core.normFont(a.font); fitAnnText(a); touched = true; }
    }
    if (touched && G.Render && G.Render.preview) G.Render.preview();
  };

  function textPanel() {
    const html = open('text', 'نص', `
      <div class="row"><input class="num" id="txtInput" placeholder="اكتب النص هنا" style="text-align:right"></div>
      <div class="row"><span class="lbl">حجم</span><input type="range" id="sl_fs" min="2" max="30" step="0.5" value="${UI.fontSize * 100}"><b id="sl_fs_v" style="font-size:12px">${Math.round(UI.fontSize * 100)}</b></div>
      <div class="row"><span class="lbl">انحناء<b id="sl_cv_v">${Math.round(UI.curve || 0)}</b></span><input type="range" id="sl_cv" min="-100" max="100" step="1" value="${Math.round(UI.curve || 0)}"></div>
      <div class="seg" id="fontSeg">
        ${[['system-ui', 'عادي'], ['"IF Kufi",system-ui', 'كوفي'], ['Georgia,serif', 'سيريف'], ['"IF Mono",ui-monospace,"Courier New",monospace', 'مونو']]
        .map(([v, n]) => `<button data-f="${v.replace(/"/g, '&quot;')}" class="${UI.font === v ? 'on' : ''}">${n}</button>`).join('')}
      </div>
      <div class="row" style="margin-top:8px">
        <input type="color" id="txtColor" value="${UI.color}">
        <div class="seg" id="alignSeg">
          ${[['right', 'يمين'], ['center', 'وسط'], ['left', 'شمال']].map(([v, n]) => `<button data-a="${v}" class="${UI.align === v ? 'on' : ''}">${n}</button>`).join('')}
        </div>
      </div>
      <div class="grid3" style="margin-top:8px">
        <button class="ctl ${UI.bold ? 'on' : ''}" id="txtBold">عريض</button>
        <button class="ctl ${UI.shadow ? 'on' : ''}" id="txtShadow">ظل</button>
        <button class="ctl" id="txtDel">امسح المحدد</button>
      </div>
      <p class="hint">دوس على الصورة عشان تحط النص، واسحبه من مكانه. «انحناء» بيلفّ النص على قوس، والحروف العربي بتفضل متصلة.</p>`);
    const inp = html.querySelector('#txtInput');
    inp.addEventListener('input', () => {
      let sel = G.Core.selected();
      // typing with nothing selected puts the text in the middle of the photo,
      // so writing something always shows up instead of going nowhere
      if (!(sel && sel.type === 'text') && inp.value.trim()) {
        const c = S.crop;
        sel = G.Core.addAnn({
          type: 'text', x: c.x + c.w / 2, y: c.y + c.h / 2, text: inp.value,
          size: fitTextSize(inp.value, fontSizePx()), baseSize: fontSizePx(),
          color: UI.color, font: UI.font,
          bold: UI.bold, align: UI.align, shadow: UI.shadow, curve: UI.curve || 0
        });
        G.Core.push();
      }
      if (sel && sel.type === 'text') { sel.text = inp.value; fitAnnText(sel); G.Render.preview(); }
    });
    inp.addEventListener('change', () => G.Core.push());
    bindSlider('cv', v => {
      UI.curve = Math.round(v);
      const sel = G.Core.selected();
      if (sel && sel.type === 'text') { sel.curve = UI.curve; G.Render.preview(); }
    }, v => Math.round(v));
    bindSlider('fs', v => {
      UI.fontSize = v / 100;
      const sel = G.Core.selected();
      if (sel && sel.type === 'text') { sel.baseSize = fontSizePx(); fitAnnText(sel); G.Render.preview(); }
    }, v => Math.round(v));
    html.querySelectorAll('#fontSeg button').forEach(b => b.onclick = () => {
      UI.font = b.dataset.f;
      html.querySelectorAll('#fontSeg button').forEach(x => x.classList.toggle('on', x === b));
      const sel = G.Core.selected();
      if (sel && sel.type === 'text') { sel.font = UI.font; fitAnnText(sel); G.Render.preview(); }
    });
    html.querySelector('#txtColor').oninput = (e) => {
      UI.color = e.target.value;
      const sel = G.Core.selected();
      if (sel && sel.type === 'text') { sel.color = UI.color; G.Render.preview(); }
    };
    html.querySelectorAll('#alignSeg button').forEach(b => b.onclick = () => {
      UI.align = b.dataset.a;
      html.querySelectorAll('#alignSeg button').forEach(x => x.classList.toggle('on', x === b));
      const sel = G.Core.selected();
      if (sel && sel.type === 'text') { sel.align = UI.align; fitAnnText(sel); G.Render.preview(); }
    });
    html.querySelector('#txtBold').onclick = (e) => {
      UI.bold = !UI.bold; e.currentTarget.classList.toggle('on', UI.bold);
      const sel = G.Core.selected();
      if (sel && sel.type === 'text') { sel.bold = UI.bold; fitAnnText(sel); G.Render.preview(); }
    };
    html.querySelector('#txtShadow').onclick = (e) => {
      UI.shadow = !UI.shadow; e.currentTarget.classList.toggle('on', UI.shadow);
      const sel = G.Core.selected();
      if (sel && sel.type === 'text') { sel.shadow = UI.shadow; G.Render.preview(); }
    };
    html.querySelector('#txtDel').onclick = () => {
      if (S.selId) { G.Core.removeAnn(S.selId); G.Core.push(); G.Render.preview(); }
    };
  }

  function fontSizePx() { return Math.max(8, UI.fontSize * outSize().h); }

  /* ---------------- draw ---------------- */
  function drawPanel() {
    const html = open('draw', 'رسم', `
      <div class="row"><span class="lbl">حجم الفرشاة</span><input type="range" id="sl_br" min="1" max="60" step="1" value="${UI.brush}"><b id="sl_br_v" style="font-size:12px">${UI.brush}</b></div>
      <div class="row"><span class="lbl">حدة الحرف</span><input type="range" id="sl_hd" min="0" max="100" step="1" value="${UI.hardness == null ? 100 : Math.round(UI.hardness * 100)}"><b id="sl_hd_v" style="font-size:12px">${UI.hardness == null ? 100 : Math.round(UI.hardness * 100)}</b></div>
      <div class="row"><span class="lbl">قوة</span><input type="range" id="sl_op" min="5" max="100" step="1" value="${Math.round((UI.opacity == null ? 1 : UI.opacity) * 100)}"><b id="sl_op_v" style="font-size:12px">${Math.round((UI.opacity == null ? 1 : UI.opacity) * 100)}</b></div>
      <div class="row"><span class="lbl">اللون</span><input type="color" id="drColor" value="${UI.color}">
        <button class="chip ${UI.erase ? 'on' : ''}" id="drErase">ممحاة</button></div>
      <p class="hint">الرسم بيروح على الطبقة المحددة. لو الطبقة الأصلية محددة، بيعمل طبقة جديدة فوقها.</p>`);
    bindSlider('br', v => { UI.brush = v; }, v => Math.round(v));
    bindSlider('hd', v => { UI.hardness = v / 100; }, v => Math.round(v));
    bindSlider('op', v => { UI.opacity = v / 100; }, v => Math.round(v));
    html.querySelector('#drColor').oninput = e => UI.color = e.target.value;
    html.querySelector('#drErase').onclick = e => { UI.erase = !UI.erase; e.currentTarget.classList.toggle('on', UI.erase); };
  }

  /* ---------------- retouch: clone, heal, dodge, burn ---------------- */
  function retouchPanel() {
    const html = open('retouch', 'ترميم وإضاءة', `
      <div class="grid3">
        ${[['clone', 'ختم'], ['heal', 'معالجة'], ['dodge', 'تفتيح'],
           ['burn', 'تغميق'], ['soften', 'تنعيم'], ['sharpen', 'حدة']]
        .map(([k, n]) => `<button class="ctl ${UI.retouch === k ? 'on' : ''}" data-r="${k}">${n}</button>`).join('')}
      </div>
      <div class="row"><span class="lbl">حجم الفرشاة</span><input type="range" id="sl_rb" min="4" max="80" step="1" value="${UI.brush}"><b id="sl_rb_v" style="font-size:12px">${UI.brush}</b></div>
      <div class="row"><span class="lbl">القوة</span><input type="range" id="sl_st" min="5" max="100" step="1" value="${UI.strength || 30}"><b id="sl_st_v" style="font-size:12px">${UI.strength || 30}</b></div>
      <div class="grid2" id="rtSrcRow" style="margin-top:6px;display:${(UI.retouch === 'clone' || UI.retouch === 'heal') ? 'grid' : 'none'}">
        <button class="btn ghost" id="rtSource">${UI.srcPoint ? 'المصدر متحدد ✓' : 'حدد المصدر'}</button>
        <button class="btn ghost" id="rtReset">مسح المصدر</button>
      </div>
      <p class="hint">الختم والمعالجة بياخدوا من نقطة المصدر: دوس "حدد المصدر" وبعدها دوس على الصورة عند المكان اللي عايز تنسخ منه. التفتيح والتغميق بيرفعوا ويوطّوا الإضاءة في الطبقة نفسها. التنعيم والحدة بيرسموا على المكان اللي تعدّي عليه الفرشاة بس، مش على الصورة كلها، وتراجع بضغطة واحدة لكل شخطة.</p>`);
    html.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
      UI.retouch = b.dataset.r;
      html.querySelectorAll('[data-r]').forEach(x => x.classList.toggle('on', x === b));
      const row = html.querySelector('#rtSrcRow');
      if (row) row.style.display = (UI.retouch === 'clone' || UI.retouch === 'heal') ? 'grid' : 'none';
    });
    bindSlider('rb', v => { UI.brush = v; }, v => Math.round(v));
    bindSlider('st', v => { UI.strength = v; }, v => Math.round(v));
    html.querySelector('#rtSource').onclick = () => {
      UI.pendingSource = true;
      G.Core.toast('دوس على الصورة عند المصدر');
    };
    html.querySelector('#rtReset').onclick = () => {
      UI.srcPoint = null; UI.cloneOffset = null;
      G.Core.toast('المصدر اتمسح');
    };
  }

  /* ---------------- shapes ---------------- */
  function shapesPanel() {
    const html = open('shapes', 'أشكال', `
      <div class="grid4">
        ${[['rect', 'مربع'], ['ellipse', 'دايرة'], ['line', 'خط'], ['arrow', 'سهم']].map(([k, n]) =>
          `<button class="ctl ${UI.shape === k ? 'on' : ''}" data-s="${k}">${n}</button>`).join('')}
      </div>
      <div class="row"><span class="lbl">السُمك</span><input type="range" id="sl_sw" min="1" max="40" step="1" value="${UI.brush}"><b id="sl_sw_v" style="font-size:12px">${UI.brush}</b></div>
      <div class="row"><span class="lbl">اللون</span><input type="color" id="shColor" value="${UI.color}">
        <button class="chip ${UI.fill ? 'on' : ''}" id="shFill">تعبئة</button></div>
      <p class="hint">اسحب على الصورة ترسم الشكل. اسحب المحدد عشان تحركه.</p>`);
    html.querySelectorAll('[data-s]').forEach(b => b.onclick = () => {
      UI.shape = b.dataset.s;
      html.querySelectorAll('[data-s]').forEach(x => x.classList.toggle('on', x === b));
    });
    bindSlider('sw', v => { UI.brush = v; }, v => Math.round(v));
    html.querySelector('#shColor').oninput = e => UI.color = e.target.value;
    html.querySelector('#shFill').onclick = e => { UI.fill = !UI.fill; e.currentTarget.classList.toggle('on', UI.fill); };
  }


  /* ---------------- layers ---------------- */
  const BLENDS = [
    ['source-over', 'عادي'], ['multiply', 'ضرب'], ['screen', 'شاشة'], ['overlay', 'تراكب'],
    ['darken', 'أغمق'], ['lighten', 'أفتح'], ['color-dodge', 'تفتيح لوني'], ['color-burn', 'تغميق لوني'],
    ['hard-light', 'ضوء قوي'], ['soft-light', 'ضوء ناعم'], ['difference', 'فرق'], ['exclusion', 'استبعاد'],
    ['hue', 'تدرج'], ['saturation', 'تشبع'], ['color', 'لون'], ['luminosity', 'إضاءة']
  ];

  function layersPanel() {
    const html = open('layers', 'الطبقات', `
      <div class="ly-list" id="lyList"></div>
      <div class="grid3" style="margin-top:8px">
        <button class="ctl" id="lyAdd"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>طبقة</button>
        <button class="ctl" id="lyUp"><svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>فوق</button>
        <button class="ctl" id="lyDown"><svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>تحت</button>
      </div>
      <button class="btn ghost" id="lyDup" style="width:100%;margin-top:6px">نسخ الطبقة</button>
      <button class="btn ghost" id="lyMerge" style="width:100%;margin-top:6px">دمج لتحت</button>
      <div class="row"><label class="lbl" for="sl_lyop">شفافية<b id="sl_lyop_v">100</b></label>
        <input type="range" id="sl_lyop" min="0" max="100" step="1" value="100"></div>
      <div class="row"><span class="lbl">دمج</span>
        <select class="num" id="lyBlend">${BLENDS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></div>
      <div class="grid3" id="lyBlendChips" style="margin-top:6px">${[['source-over', 'عادي'], ['multiply', 'ضرب'], ['screen', 'شاشة'], ['overlay', 'تراكب'], ['lighten', 'أفتح'], ['darken', 'أغمق']].map(([v, n]) => `<button class="chip" data-bl="${v}">${n}</button>`).join('')}</div>
      <div class="grid2" style="margin-top:6px">
        <button class="btn ghost" id="lyFlipH">اقلب أفقي</button>
        <button class="btn ghost" id="lyFlipV">اقلب رأسي</button>
      </div>
      <div class="grid2" style="margin-top:6px">
        <button class="btn ghost" id="lyRotL">لف ٩٠° شمال</button>
        <button class="btn ghost" id="lyRotR">لف ٩٠° يمين</button>
      </div>
      <div class="grid2" style="margin-top:6px">
        <button class="btn ghost" id="lyRename">اسم الطبقة</button>
        <button class="btn ghost" id="lyDel">امسح الطبقة</button>
      </div>
      <div class="grid2" style="margin-top:6px">
        <button class="btn ghost" id="lyMask">قناع التحديد</button>
        <button class="btn ghost" id="lyMaskOff">إظهار/إخفاء</button>
      </div>
      <div class="grid2" style="margin-top:6px">
        <button class="btn ghost" id="lyMaskPaint">ارسم على القناع</button>
        <button class="btn ghost" id="lyMaskDel">امسح القناع</button>
      </div>`);
    renderLyList(html);
    const op = html.querySelector('#sl_lyop');
    const opv = html.querySelector('#sl_lyop_v');
    const chipEls = Array.from(html.querySelectorAll('[data-bl]'));
    function syncChips() {
      const l = G.Core.activeLayer();
      const cur = (l && l.blend) || 'source-over';
      chipEls.forEach((b) => b.classList.toggle('on', b.dataset.bl === cur));
    }
    const sync = () => {
      const l = G.Core.activeLayer();
      if (!l) return;
      op.value = Math.round(l.opacity * 100);
      opv.textContent = Math.round(l.opacity * 100);
      html.querySelector('#lyBlend').value = l.blend || 'source-over';
      syncChips();
    };
    chipEls.forEach((b) => {
      b.onclick = () => {
        const l = G.Core.activeLayer(); if (!l) return;
        l.blend = b.dataset.bl;
        html.querySelector('#lyBlend').value = l.blend;
        syncChips(); G.Core.push(); G.Render.preview();
      };
    });
    sync();
    op.addEventListener('input', () => {
      const l = G.Core.activeLayer(); if (!l) return;
      l.opacity = parseFloat(op.value) / 100;
      opv.textContent = Math.round(l.opacity * 100);
      G.Render.preview();
    });
    op.addEventListener('change', () => G.Core.push());
    html.querySelector('#lyBlend').onchange = (e) => {
      const l = G.Core.activeLayer(); if (!l) return;
      l.blend = e.target.value;
      syncChips();
      G.Core.push(); G.Render.preview();
    };
    /* per-layer flip and rotate: the frame transform already moves, scales and turns a layer */
    const tfOf = (l) => { if (!l.tf) l.tf = { x: 0, y: 0, s: 1, rot: 0 }; return l.tf; };
    html.querySelector('#lyFlipH').onclick = () => {
      const l = G.Core.activeLayer(); if (!l) return;
      const t = tfOf(l); t.fx = (t.fx || 1) * -1;
      G.Core.push(); G.Render.preview(); G.Core.toast('الطبقة اتقلبت أفقي');
    };
    html.querySelector('#lyFlipV').onclick = () => {
      const l = G.Core.activeLayer(); if (!l) return;
      const t = tfOf(l); t.fy = (t.fy || 1) * -1;
      G.Core.push(); G.Render.preview(); G.Core.toast('الطبقة اتقلبت رأسي');
    };
    html.querySelector('#lyRotL').onclick = () => {
      const l = G.Core.activeLayer(); if (!l) return;
      const t = tfOf(l); t.rot = ((t.rot || 0) - 90 + 180) % 360 - 180;
      G.Core.push(); G.Render.preview(); G.Core.toast('الطبقة اتلفّت ٩٠° شمال');
    };
    html.querySelector('#lyRotR').onclick = () => {
      const l = G.Core.activeLayer(); if (!l) return;
      const t = tfOf(l); t.rot = ((t.rot || 0) + 90 + 180) % 360 - 180;
      G.Core.push(); G.Render.preview(); G.Core.toast('الطبقة اتلفّت ٩٠° يمين');
    };
    html.querySelector('#lyAdd').onclick = () => {
      G.Core.addLayer();
      G.Core.push(); renderLyList(html); sync(); G.Render.preview();
      G.Core.toast('طبقة جديدة فوق الحالية');
    };
    html.querySelector('#lyDup').onclick = () => {
      const c = G.Core.duplicateLayer(G.Core.S.activeId);
      if (!c) { G.Core.toast('مفيش طبقة أنسخها'); return; }
      G.Core.push(); renderLyList(html); sync(); G.Render.preview();
      G.Core.toast('نسخة من الطبقة فوقها');
    };
    html.querySelector('#lyMerge').onclick = () => {
      const r = G.Core.mergeDown(G.Core.S.activeId);
      if (!r.ok) { G.Core.toast(r.why); return; }
      G.Core.push([{ swap: r.swap }]);
      renderLyList(html); sync(); G.Render.preview();
      G.Core.toast('«' + r.upName + '» اندمجت في «' + r.lowName + '»');
    };
    html.querySelector('#lyUp').onclick = () => {
      if (G.Core.moveLayer(G.Core.S.activeId, 1)) { G.Core.push(); renderLyList(html); G.Render.preview(); }
    };
    html.querySelector('#lyDown').onclick = () => {
      if (G.Core.moveLayer(G.Core.S.activeId, -1)) { G.Core.push(); renderLyList(html); G.Render.preview(); }
    };
    const maskBtn = html.querySelector('#lyMaskPaint');
    if (maskBtn) maskBtn.classList.toggle('on', !!UI.maskPaint);
    html.querySelector('#lyMask').onclick = () => {
      const l = G.Core.activeLayer();
      if (!l) return;
      const had = G.Core.hasSelection();
      G.Core.addMask(l.id, had);
      G.Core.push(); renderLyList(html); G.Render.preview();
      G.Core.toast(had ? 'القناع اتعمل من التحديد' : 'قناع أبيض — ارسم عليه بالأسود يخفي');
    };
    html.querySelector('#lyMaskOff').onclick = () => {
      const l = G.Core.activeLayer();
      if (!l || !l.mask) { G.Core.toast('مفيش قناع على الطبقة دي'); return; }
      l.maskOn = l.maskOn === false;
      G.Core.push(); renderLyList(html); G.Render.preview();
    };
    html.querySelector('#lyMaskPaint').onclick = (e) => {
      const l = G.Core.activeLayer();
      if (!l || !l.mask) { G.Core.toast('اعمل قناع الأول'); return; }
      UI.maskPaint = !UI.maskPaint;
      e.currentTarget.classList.toggle('on', UI.maskPaint);
      G.Core.toast(UI.maskPaint ? 'الفرشاة بترسم على القناع (أسود يخفي)' : 'الفرشاة رجعت للصورة');
    };
    html.querySelector('#lyMaskDel').onclick = () => {
      const l = G.Core.activeLayer();
      if (!l || !l.mask) { G.Core.toast('مفيش قناع'); return; }
      G.Core.removeMask(l.id);
      UI.maskPaint = false;
      G.Core.push(); renderLyList(html); G.Render.preview();
    };
    html.querySelector('#lyRename').onclick = () => {
      const l = G.Core.activeLayer(); if (!l) return;
      const n = prompt('اسم الطبقة', l.name);
      if (!n) return;
      l.name = n.trim();
      G.Core.push(); renderLyList(html);
    };
    html.querySelector('#lyDel').onclick = () => {
      const l = G.Core.activeLayer(); if (!l) return;
      if (!G.Core.deleteLayer(l.id)) { G.Core.toast('لازم تفضل طبقة واحدة على الأقل'); return; }
      G.Core.push(); renderLyList(html); sync(); G.Render.preview();
    };
  }

  function renderLyList(html) {
    const box = html.querySelector('#lyList');
    const S = G.Core.S;
    box.innerHTML = S.layers.slice().reverse().map(l => `
      <div class="ly-row ${l.id === S.activeId ? 'on' : ''}" data-l="${l.id}">
        <button class="ly-eye ${l.visible ? '' : 'off'}" data-eye="${l.id}" title="إظهار/إخفاء">${l.visible ? '👁' : '🚫'}</button>
        <span class="ly-name">${escapeHtml(l.name)}${l.kind === 'base' ? ' <i>(الأصل)</i>' : ''}</span>
        <span class="ly-meta">${l.mask ? (l.maskOn === false ? 'قناع مقفول' : 'قناع') + ' · ' : ''}${Math.round(l.opacity * 100)}%</span>
      </div>`).join('');
    box.querySelectorAll('.ly-row').forEach(row => row.onclick = (e) => {
      if (e.target.closest('[data-eye]')) return;
      G.Core.S.activeId = row.dataset.l;
      renderLyList(html);
      const l = G.Core.activeLayer();
      html.querySelector('#sl_lyop').value = Math.round(l.opacity * 100);
      html.querySelector('#sl_lyop_v').textContent = Math.round(l.opacity * 100);
      html.querySelector('#lyBlend').value = l.blend || 'source-over';
      G.Render.preview();
    });
    box.querySelectorAll('[data-eye]').forEach(b => b.onclick = (e) => {
      e.stopPropagation();
      const l = G.Core.S.layers.find(x => x.id === b.dataset.eye);
      l.visible = !l.visible;
      G.Core.push(); renderLyList(html); G.Render.preview();
    });
  }

  function escapeHtml(t) {
    return String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function syncFromState() {
    if (!UI.panel) return;
    /* undo and redo put a different curve in the state, and the curve canvas is
       painted once when the panel opens, so it has to be repainted here */
    if (UI.panel === 'adjust' && G.Panels.redrawCurve) G.Panels.redrawCurve();
  }

  function selectPanel() {
    const html = open('select', 'تحديد', `
      <div class="grid3">
        ${[['rect', 'مستطيل'], ['lasso', 'لاسو'], ['wand', 'عصا سحرية']]
        .map(([k, n]) => `<button class="ctl ${UI.selTool === k ? 'on' : ''}" data-st="${k}">${n}</button>`).join('')}
      </div>
      <div class="grid3" style="margin-top:8px">
        ${[['replace', 'جديد'], ['add', 'إضافة'], ['sub', 'طرح']]
        .map(([k, n]) => `<button class="chip ${UI.selMode === k ? 'on' : ''}" data-sm="${k}">${n}</button>`).join('')}
      </div>
      <div class="row"><label class="lbl" for="sl_tol">تسامح العصا<b id="sl_tol_v">${UI.tolerance == null ? 24 : UI.tolerance}</b></label>
        <input type="range" id="sl_tol" min="1" max="100" step="1" value="${UI.tolerance == null ? 24 : UI.tolerance}"></div>
      <div class="grid2" style="margin-top:6px">
        <button class="btn ghost" id="selAll">تحديد الكل</button>
        <button class="btn ghost" id="selInv">اعكس</button>
      </div>
      <div class="grid2" style="margin-top:6px">
        <button class="btn ghost" id="selNone">امسح التحديد</button>
        <button class="btn ghost" id="selDel">امسح المحتوى</button>
      </div>
      <button class="btn ghost" id="selCrop" style="margin-top:6px">قص على التحديد</button>
      <p class="hint">التحديد بيقيّد الرسم والختم والتفتيح/التغميق وتعديل الألوان والمسح. المستطيل واللاسو بالسحب، والعصا بدوسة على لون.</p>`);
    html.querySelectorAll('[data-st]').forEach(b => b.onclick = () => {
      UI.selTool = b.dataset.st;
      html.querySelectorAll('[data-st]').forEach(x => x.classList.toggle('on', x === b));
    });
    html.querySelectorAll('[data-sm]').forEach(b => b.onclick = () => {
      UI.selMode = b.dataset.sm;
      html.querySelectorAll('[data-sm]').forEach(x => x.classList.toggle('on', x === b));
    });
    bindSlider('tol', v => { UI.tolerance = v; }, v => Math.round(v));
    html.querySelector('#selAll').onclick = () => G.Tools.selectAll();
    html.querySelector('#selInv').onclick = () => G.Tools.invertSelection();
    html.querySelector('#selNone').onclick = () => G.Tools.clearSelection();
    html.querySelector('#selDel').onclick = () => G.Tools.deleteSelection();
    html.querySelector('#selCrop').onclick = () => G.Tools.cropToSelection();
  }

  function cutoutPanel() {
    const html = open('cutout', 'إزالة الخلفية', `
      <p class="hint">بيبدأ من أطراف الصورة ويمشي لجوّه على اللون المتشابه، فبيمسك الخلفية اللي متصلة بالحواف ويسيب اللي في النص. مناسب لخلفية سادة أو هادية؛ الخلفية المليانة تفاصيل محتاجة تحدّد بنفسك.</p>
      <div class="row"><label class="lbl" for="sl_bgt">حساسية الحافة<b id="sl_bgt_v">${UI.bgTol}</b></label>
        <input type="range" id="sl_bgt" min="4" max="60" step="1" value="${UI.bgTol}"></div>
      <div class="row"><label class="lbl" for="sl_bgf">نعومة الحافة<b id="sl_bgf_v">${UI.bgFeather}</b></label>
        <input type="range" id="sl_bgf" min="0" max="8" step="0.5" value="${UI.bgFeather}"></div>
      <div class="grid2" style="margin-top:6px">
        <button class="btn ghost" id="bgShow">اعرض التحديد</button>
        <button class="btn" id="bgGo">شيل الخلفية</button>
      </div>
      <p class="hint" id="bgInfo">جرّب الأول «اعرض التحديد» وتشوف الأجزاء اللي هتتشال قبل ما تتشال.</p>`);
    bindSlider('bgt', v => { UI.bgTol = Math.round(v); }, v => Math.round(v));
    bindSlider('bgf', v => { UI.bgFeather = v; }, v => (Math.round(v * 2) / 2));
    const info = html.querySelector('#bgInfo');
    html.querySelector('#bgShow').onclick = () => {
      const r = G.Tools.removeBackground(false);
      info.textContent = 'التحديد بيغطي ' + r.pct + '% من الصورة — اتعمل في ' + r.ms + ' مللي. لو زود أو قل، حرّك «حساسية الحافة».';
    };
    html.querySelector('#bgGo').onclick = () => {
      G.Core.busy(true, 'بشيل الخلفية…');
      setTimeout(() => {
        const r = G.Tools.removeBackground(true);
        G.Core.busy(false);
        info.textContent = 'اتشال ' + r.pct + '% من الصورة في ' + r.ms + ' مللي. لو فيه حواف زيادة استخدم «ترميم» أو «تحديد» وامسحها.';
        G.Core.toast('الخلفية اتشالت');
      }, 40);
    };
  }

  function zoomPanel() {
    const z = Math.round((G.Core.S.view.zoom || 1) * 100);
    const html = open('zoom', 'تكبير وتحريك', `
      <div class="grid4">
        <button class="ctl" data-z="1">100%</button>
        <button class="ctl" data-z="2">200%</button>
        <button class="ctl" data-z="4">400%</button>
        <button class="ctl" data-z="0.5">½</button>
      </div>
      <div class="row"><label class="lbl" for="sl_zm">تكبير<b id="sl_zm_v">${z}%</b></label>
        <input type="range" id="sl_zm" min="100" max="800" step="10" value="${Math.max(100, z)}"></div>
      <p class="hint">اسحب بإصبعين للتحريك، وقرّب/بعّد بإصبعين للتكبير. الفرشاة والقلم بيشتغلوا عادي وقت التكبير.</p>`);
    const sl = html.querySelector('#sl_zm');
    sl.addEventListener('input', () => {
      html.querySelector('#sl_zm_v').textContent = sl.value + '%';
      G.Tools.setZoom(sl.value / 100);
    });
    html.querySelectorAll('[data-z]').forEach(b => b.onclick = () => {
      const v = parseFloat(b.dataset.z);
      G.Tools.setZoom(v < 1 ? 1 : v);
      sl.value = Math.max(100, Math.round(v * 100));
      html.querySelector('#sl_zm_v').textContent = sl.value + '%';
    });
  }

  /* keeps the clone-source button label in sync after a source point is picked */
  function refreshRetouch() {
    const b = document.querySelector('#rtSource');
    if (b) b.textContent = UI.srcPoint ? 'المصدر متحدد ✓' : 'حدد المصدر';
  }

  /* ---------------- gradient ---------------- */
  function gradientPanel() {
    const html = open('gradient', 'تدرّج', `
      <div class="grid2">
        <div class="row"><span class="lbl">لون ١</span><input type="color" id="grA" value="${UI.gradA || '#ff8a3d'}"></div>
        <div class="row"><span class="lbl">لون ٢</span><input type="color" id="grB" value="${UI.gradB || '#101828'}"></div>
      </div>
      <div class="row"><span class="lbl">الشفافية</span><input type="range" id="sl_go" min="10" max="100" step="1" value="${UI.gradOpacity || 60}"><b id="sl_go_v" style="font-size:12px">${UI.gradOpacity || 60}</b></div>
      <div class="grid2">
        <button class="ctl ${UI.gradRadial ? '' : 'on'}" data-g="linear">خطي</button>
        <button class="ctl ${UI.gradRadial ? 'on' : ''}" data-g="radial">دايري</button>
      </div>
      <p class="hint">اسحب على الصورة من النقطة اللي تحب التدرّج يبدأ منها للنقطة اللي يخلص عندها. التدرّج بيروح على طبقة جديدة فوق الصورة، فتقدر تخفيه أو تمسحه من لوحة الطبقات، ولو فيه تحديد بيتقيد بيه.</p>`);
    html.querySelector('#grA').oninput = e => UI.gradA = e.target.value;
    html.querySelector('#grB').oninput = e => UI.gradB = e.target.value;
    bindSlider('go', v => { UI.gradOpacity = v; }, v => Math.round(v));
    html.querySelectorAll('[data-g]').forEach(b => b.onclick = () => {
      UI.gradRadial = b.dataset.g === 'radial';
      html.querySelectorAll('[data-g]').forEach(x => x.classList.toggle('on', x === b));
    });
  }

  Object.assign(G.Panels, { cropPanel, straightenPanel, resizePanel, adjustPanel, detailPanel, filtersPanel, textPanel, drawPanel, shapesPanel, layersPanel, retouchPanel, zoomPanel, selectPanel, gradientPanel, cutoutPanel, autoEnhance, refreshRetouch, close, syncFromState, fontSizePx, applyFilter, open });
  /* core calls G.UI.syncFromState after an undo or a redo; the panels side owns it */
  G.UI.syncFromState = syncFromState;

  /* ---------------- side rail: each panel setting becomes a circle on the edge ---------------- */
  const RAIL_SKIP = { layers: 1, draw: 1, save: 1 };  /* a list of layers needs names and thumbnails, not circles; the save sheet is a form, not a dial */
  const RAIL_ICONS = {
    'حجم': '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/>',
    'عرض': '<path d="M3 12h18"/><path d="m7 8-4 4 4 4"/><path d="m17 8 4 4-4 4"/>',
    'الطول': '<path d="M12 3v18"/><path d="m8 7 4-4 4 4"/><path d="m8 17 4 4 4-4"/>',
    'لون': '<circle cx="12" cy="12" r="8"/><path d="M12 4v16"/>',
    'شفافية': '<circle cx="12" cy="12" r="8"/><path d="M12 12 19 5"/>',
    'قوة': '<circle cx="12" cy="12" r="8"/><path d="M12 12 19 5"/>',
    'حدة': '<path d="M4 18 9 6l3 8 3-5 5 9"/>',
    'زاوية': '<path d="M4 20h16"/><path d="M4 20 14 6"/><path d="M9 20a6 6 0 0 1 2-4"/>',
    'نسبة': '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/>',
    'قص': '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M2 6h14a2 2 0 0 1 2 2v14"/>',
    'شكل': '<rect x="3" y="4" width="9" height="9" rx="1.5"/><circle cx="16" cy="15" r="5"/>',
    'الشكل': '<rect x="3" y="4" width="9" height="9" rx="1.5"/><circle cx="16" cy="15" r="5"/>',
    'خط': '<path d="M5 6V4h14v2"/><path d="M12 4v16"/><path d="M9 20h6"/>',
    'اتجاه': '<path d="M4 12h16"/><path d="m16 8 4 4-4 4"/>',
    'وضع': '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/>',
    'مستوى': '<path d="M4 7h16M4 12h16M4 17h10"/>',
    'تدرج': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 21 21 3"/>',
    'افتراضي': '<path d="M4 8h10M18 8h2M4 14h4M12 14h8M4 20h12M20 20h0"/>'
  };
  function railIcon(text) {
    const k = Object.keys(RAIL_ICONS).find((key) => (text || '').indexOf(key) >= 0);
    return '<svg viewBox="0 0 24 24">' + (k ? RAIL_ICONS[k] : RAIL_ICONS['افتراضي']) + '</svg>';
  }
  function railCaption(node) {
    if (node.dataset && node.dataset.cap) return node.dataset.cap;
    if (node.classList.contains('row')) {
      const lbl = node.querySelector('.lbl');
      const t = lbl ? (lbl.textContent || '').trim() : '';
      if (t) return t.replace(/\d+([.,]\d+)?%?$/, '').trim() || 'إعداد';
      /* a row with no label of its own: name it from what is inside it */
      const inner = (node.id || '') + ' ' + [...node.querySelectorAll('[id]')].map((n) => n.id).join(' ') + ' ' +
        [...node.querySelectorAll('[placeholder]')].map((n) => n.getAttribute('placeholder') || '').join(' ');
      if (/align/i.test(inner)) return 'محاذاة';
      if (/txt|text|input/i.test(inner)) return 'النص';
      if (/color|col_|clr/i.test(inner)) return 'لون';
      return 'إعداد';
    }
    const id = node.id || '';
    if (/ratio/i.test(id)) return 'نسبة';
    if (/font/i.test(id)) return 'خط';
    if (/align/i.test(id)) return 'محاذاة';
    if (/fchip|filter/i.test(id)) return 'فلاتر';
    if (/shape/i.test(id)) return 'شكل';
    return 'خيارات';
  }
  G.Panels = G.Panels || {};
  G.Panels.buildRail = function () {
    const panel = document.getElementById('panel');
    const bodyEl = document.getElementById('panelBody');
    if (!panel || !bodyEl) return;
    const railMode = document.body.dataset.rail === '1';
    if (!railMode) {
      bodyEl.querySelectorAll('.rail-circ').forEach((n) => { n.classList.remove('rail-circ', 'rail-open'); });
      panel.style.bottom = '';
      return;
    }
    /* sit just above the tool strip so the rail never covers a tool */
    const tb = document.getElementById('toolbar');
    if (tb) { const tr = tb.getBoundingClientRect(); panel.style.bottom = Math.max(64, Math.round(window.innerHeight - tr.top + 8)) + 'px'; }
    let extras = 0;
    let more = bodyEl.querySelector('.rail-more');
    [...bodyEl.children].forEach((node) => {
      if (node === more) return;
      if (node.classList.contains('rail-circ')) { if (node.classList.contains('rail-extra')) extras++; return; }
      if (node.matches('.row, .seg, .chips, .group')) {
        node.classList.add('rail-circ');
        if (!node.querySelector('.rail-x')) {
          const x = document.createElement('button');
          x.className = 'rail-x';
          x.setAttribute('aria-label', 'إغلاق');
          x.textContent = '✕';
          node.appendChild(x);
        }
        const cap = document.createElement('span');
        cap.className = 'rail-cap';
        const label = railCaption(node);
        cap.innerHTML = railIcon(label) + '<span>' + label + '</span>';
        node.appendChild(cap);
      } else {
        node.classList.add('rail-extra');
        extras++;
      }
    });
    /* one extra circle holds whatever does not fit the circle model (curve editor, hints, presets, lists) */
    if (!more) {
      more = document.createElement('div');
      more.className = 'rail-circ rail-more';
      more.innerHTML = '<button class="rail-x" aria-label="إغلاق">✕</button>' +
        '<span class="rail-cap"><svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/></svg><span>المزيد</span></span>';
      bodyEl.appendChild(more);
    }
    /* the extras live inside that circle, so they open beside it instead of stretching the column */
    [...bodyEl.children].forEach((node) => {
      if (node === more || node.classList.contains('rail-circ')) return;
      if (node.parentElement !== more) more.appendChild(node);
    });
    if (!more.querySelector('.rail-extra') && !extras) more.remove();
  };
  /* rotating a phone or resizing across the breakpoint swaps a rail for a sheet,
     so the open panel is rebuilt once the new width settles */
  /* the sheet's contents are rebuilt on every open, and some panels fill in after that
     (layer thumbnails, retouch rows), so watch the body itself instead of guessing when */
  (function watchPanelBody() {
    const b = document.getElementById('panelBody');
    if (!b || typeof MutationObserver === 'undefined') return;
    new MutationObserver(() => { if (G.Panels.markScroll) G.Panels.markScroll(); })
      .observe(b, { childList: true, subtree: true });
  })();

  (function wireBreakpoint() {
    if (!window.matchMedia) return;
    const mq = window.matchMedia(PHONE_Q);
    const onChange = () => { if (UI.panel && G.Panels.open) G.Panels.open(UI.panel); };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  })();

  (function wireRail() {
    const bodyEl = document.getElementById('panelBody');
    if (!bodyEl || bodyEl.dataset.railWired) return;
    bodyEl.dataset.railWired = '1';
    bodyEl.addEventListener('click', (ev) => {
      const circ = ev.target.closest('.rail-circ');
      if (!circ || document.body.dataset.rail !== '1') return;
      if (ev.target.closest('.rail-x')) {
        circ.classList.remove('rail-open');
        bodyEl.classList.remove('rail-more-open');
        return;
      }
      /* inside an open popover the tap belongs to the control, not to the circle */
      if (circ.classList.contains('rail-open') && !ev.target.closest('.rail-cap')) return;
      if (circ.classList.contains('rail-more')) {
        const open = circ.classList.toggle('rail-open');
        bodyEl.classList.toggle('rail-more-open', open);
        if (open) {
          const r = circ.getBoundingClientRect();
          fitPop(circ, r.top - 8);
        }
        return;
      }
      const wasOpen = circ.classList.contains('rail-open');
      bodyEl.querySelectorAll('.rail-circ.rail-open').forEach((n) => n.classList.remove('rail-open'));
      bodyEl.classList.remove('rail-more-open');
      if (wasOpen) return;
      circ.classList.add('rail-open');
      const r = circ.getBoundingClientRect();
      fitPop(circ, r.top - 8);
    }, true);
    /* keep a popover fully on screen: its real height decides how far up it may start */
    const fitPop = (circ, wantTop) => {
      circ.style.maxHeight = Math.max(180, window.innerHeight - 24) + 'px';
      const hh = circ.offsetHeight || 300;
      const top = Math.min(wantTop, window.innerHeight - hh - 12);
      circ.style.top = Math.max(8, Math.round(top)) + 'px';
    };
    /* the popover can be dragged by its header strip so it never has to sit on what he is editing */
    let popDrag = null;
    bodyEl.addEventListener('pointerdown', (ev) => {
      const circ = ev.target.closest('.rail-circ.rail-open');
      if (!circ) return;
      if (ev.target.closest('input,button,select,textarea,.seg,.chips,.row,canvas')) return;
      const r = circ.getBoundingClientRect();
      circ.style.left = r.left + 'px';
      circ.style.top = r.top + 'px';
      popDrag = { node: circ, dx: ev.clientX - r.left, dy: ev.clientY - r.top };
      try { circ.setPointerCapture(ev.pointerId); } catch (e) { /* not fatal */ }
    });
    window.addEventListener('pointermove', (ev) => {
      if (!popDrag) return;
      const w = popDrag.node.offsetWidth || 206;
      const hh = popDrag.node.offsetHeight || 320;
      popDrag.node.style.left = Math.max(2, Math.min(window.innerWidth - w - 2, ev.clientX - popDrag.dx)) + 'px';
      const tb = document.getElementById('toolbar');
      const floor = (tb ? tb.getBoundingClientRect().top : window.innerHeight) - 6;
      popDrag.node.style.top = Math.max(2, Math.min(Math.min(window.innerHeight - hh - 2, floor - hh), ev.clientY - popDrag.dy)) + 'px';
    });
    window.addEventListener('pointerup', () => { popDrag = null; });
    window.addEventListener('pointercancel', () => { popDrag = null; });
    /* tapping outside a popover closes it, so the photo stays usable */
    document.getElementById('view').addEventListener('pointerdown', () => {
      bodyEl.querySelectorAll('.rail-circ.rail-open').forEach((n) => n.classList.remove('rail-open'));
      bodyEl.classList.remove('rail-more-open');
    }, true);
  })();
})(window);
