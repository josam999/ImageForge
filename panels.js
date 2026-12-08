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
    ratio: 'free',
    editingTextId: null
  };

  const body = () => document.getElementById('panelBody');

  function open(id, title, html) {
    UI.panel = id;
    const panel = document.getElementById('panel');
    body().innerHTML = '<div class="panel-head"><span class="panel-title">' + title + '</span>' +
      '<button class="panel-x" data-close="1">✕</button></div>' + html;
    panel.hidden = false;
    document.body.classList.add('panel-open');
    $$('.tool').forEach(b => b.classList.toggle('on', b.dataset.tool === id));
    requestAnimationFrame(() => {
      const h = panel.getBoundingClientRect().height;
      document.documentElement.style.setProperty('--panelh', h + 'px');
      G.Render.preview();
    });
    const x = body().querySelector('[data-close]');
    if (x) x.onclick = close;
    return body();
  }

  function close() {
    const panel = document.getElementById('panel');
    panel.hidden = true;
    document.body.classList.remove('panel-open');
    document.documentElement.style.setProperty('--panelh', '0px');
    UI.panel = null;
    $$('.tool').forEach(b => b.classList.remove('on'));
    if (G.Tools) G.Tools.stopCrop();
    G.Render.preview();
  }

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
      <p class="hint">الميل هنا بيزوّم الصورة تلقائي عشان ما يبانش فراغ في الأطراف. اسحب الشريط أو استخدم الأزرار.</p>`);
    bindSlider('angle', (v) => { S.angle = v; G.Render.preview(); }, v => v.toFixed(1) + '°');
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
  function adjustPanel() {
    const a = S.adj;
    const html = open('adjust', 'تعديل الألوان', `
      ${slider('سطوع', 'brightness', 30, 180, 1, a.brightness)}
      ${slider('تباين', 'contrast', 30, 200, 1, a.contrast)}
      ${slider('تعريض', 'exposure', -100, 100, 1, a.exposure)}
      ${slider('تشبع', 'saturation', 0, 220, 1, a.saturation)}
      ${slider('حرارة', 'temperature', -100, 100, 1, a.temperature)}
      ${slider('تدرّج لوني', 'hue', -180, 180, 1, a.hue)}
      ${slider('تظليل الأطراف', 'vignette', 0, 100, 1, a.vignette)}
      <div class="grid2" style="margin-top:10px">
        <button class="btn ghost" id="adjReset">تصفير</button>
        <button class="btn" id="adjSaveFilter">احفظ كفلتر</button>
      </div>`);
    ['brightness', 'contrast', 'exposure', 'saturation', 'temperature', 'hue', 'vignette'].forEach(k => {
      bindSlider(k, (v, done) => { S.adj[k] = v; G.Render.preview(); if (done) G.Core.push(); });
    });
    html.querySelector('#adjReset').onclick = () => {
      S.adj = Object.assign({}, P.ZERO, { blur: S.adj.blur, sharpen: S.adj.sharpen });
      S.filterId = 'none'; G.Core.push(); G.Render.preview(); adjustPanel();
    };
    html.querySelector('#adjSaveFilter').onclick = () => saveAsFilter();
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
      G.Core.toast('الفلتر اتحفظ');
      filtersPanel();
    };
  }

  function saveAsFilter() {
    const nm = prompt('اسم الفلتر', 'فلتر ' + new Date().toLocaleDateString('ar-EG'));
    if (!nm) return;
    const rec = P.add(nm.trim(), S.adj, null);
    S.filterId = rec.id;
    G.Core.toast('اتحفظ في الفلاتر');
    if (UI.panel === 'filters') filtersPanel();
  }

  /* ---------------- text ---------------- */
  function textPanel() {
    const html = open('text', 'نص', `
      <div class="row"><input class="num" id="txtInput" placeholder="اكتب النص هنا" style="text-align:right"></div>
      <div class="row"><span class="lbl">حجم</span><input type="range" id="sl_fs" min="2" max="30" step="0.5" value="${UI.fontSize * 100}"><b id="sl_fs_v" style="font-size:12px">${Math.round(UI.fontSize * 100)}</b></div>
      <div class="seg" id="fontSeg">
        ${[['system-ui', 'عادي'], ['"Noto Kufi Arabic",system-ui', 'كوفي'], ['Georgia,serif', 'سيريف'], ['"Courier New",monospace', 'مونو']]
        .map(([v, n]) => `<button data-f="${v}" class="${UI.font === v ? 'on' : ''}">${n}</button>`).join('')}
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
      <p class="hint">دوس على الصورة عشان تحط النص، واسحبه من مكانه.</p>`);
    const inp = html.querySelector('#txtInput');
    inp.addEventListener('input', () => {
      const sel = G.Core.selected();
      if (sel && sel.type === 'text') { sel.text = inp.value; G.Render.preview(); }
    });
    inp.addEventListener('change', () => G.Core.push());
    bindSlider('fs', v => {
      UI.fontSize = v / 100;
      const sel = G.Core.selected();
      if (sel && sel.type === 'text') { sel.size = fontSizePx(); G.Render.preview(); }
    }, v => Math.round(v));
    html.querySelectorAll('#fontSeg button').forEach(b => b.onclick = () => {
      UI.font = b.dataset.f;
      html.querySelectorAll('#fontSeg button').forEach(x => x.classList.toggle('on', x === b));
      const sel = G.Core.selected();
      if (sel && sel.type === 'text') { sel.font = UI.font; G.Render.preview(); }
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
      if (sel && sel.type === 'text') { sel.align = UI.align; G.Render.preview(); }
    });
    html.querySelector('#txtBold').onclick = (e) => {
      UI.bold = !UI.bold; e.currentTarget.classList.toggle('on', UI.bold);
      const sel = G.Core.selected();
      if (sel && sel.type === 'text') { sel.bold = UI.bold; G.Render.preview(); }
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
      <div class="row"><span class="lbl">اللون</span><input type="color" id="drColor" value="${UI.color}">
        <button class="chip ${UI.erase ? 'on' : ''}" id="drErase">ممحاة</button></div>
      <div class="grid3" style="margin-top:8px">
        <button class="ctl" id="drUndo">امسح آخر خط</button>
        <button class="ctl" id="drClear">امسح الكل</button>
      </div>
      <p class="hint">الرسم على طبقة فوق الصورة — مش بيلمس الأصل.</p>`);
    bindSlider('br', v => { UI.brush = v; }, v => Math.round(v));
    html.querySelector('#drColor').oninput = e => UI.color = e.target.value;
    html.querySelector('#drErase').onclick = e => { UI.erase = !UI.erase; e.currentTarget.classList.toggle('on', UI.erase); };
    html.querySelector('#drUndo').onclick = () => {
      for (let i = S.ann.length - 1; i >= 0; i--) if (S.ann[i].type === 'stroke') { S.ann.splice(i, 1); break; }
      G.Core.push(); G.Render.preview();
    };
    html.querySelector('#drClear').onclick = () => {
      S.ann = S.ann.filter(a => a.type !== 'stroke');
      G.Core.push(); G.Render.preview();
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

  function syncFromState() {
    if (!UI.panel) return;
    const map = { adjust: adjustPanel, filters: filtersPanel, detail: detailPanel, resize: resizePanel, straighten: straightenPanel, shapes: shapesPanel, draw: drawPanel, text: textPanel };
    // panels rebuild only on demand; sliders already reflect their own value
  }

  G.Panels = { cropPanel, straightenPanel, resizePanel, adjustPanel, detailPanel, filtersPanel, textPanel, drawPanel, shapesPanel, close, syncFromState, fontSizePx, applyFilter, open };
})(window);
