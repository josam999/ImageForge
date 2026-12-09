/* ImageForge — wiring. */
(function (G) {
  'use strict';
  const { S } = G.Core;
  const $ = G.$, $$ = G.$$;

  const UI = G.UI = G.UI || {};

  /* the toolbar is wider than a phone screen: it scrolls sideways, and the panel
     sits above it so every tool stays one tap away while a panel is open */
  let barMoved = 0;
  function setToolbarVar() {
    const bar = $('#toolbar');
    const h = bar.hidden ? 0 : Math.round(bar.getBoundingClientRect().height);
    document.documentElement.style.setProperty('--toolbarh', h + 'px');
  }
  window.addEventListener('resize', setToolbarVar);
  (function toolbarDrag() {
    const bar = $('#toolbar');
    if (!bar) return;
    /* The strip is wider than the phone. Chrome on Android pans it natively, but
       when it does not (or the drag is swallowed) we move it ourselves. The sign
       is never assumed: the browser's own scrollLeft model for RTL is measured
       first, then a logical offset (0 = first item, max = last item) is mapped
       back onto it, so the strip always follows the thumb in both directions. */
    const rtl = () => getComputedStyle(bar).direction === 'rtl';
    let negModel = null;
    function detectModel() {
      if (negModel !== null) return negModel;
      const keep = bar.scrollLeft;
      bar.scrollLeft = -1;
      negModel = bar.scrollLeft < 0;
      bar.scrollLeft = keep;
      return negModel;
    }
    const maxScroll = () => Math.max(0, bar.scrollWidth - bar.clientWidth);
    function toLogical(v) {
      if (!rtl()) return v;
      return detectModel() ? -v : maxScroll() - v;
    }
    function toLeft(l) {
      const lim = maxScroll();
      const val = Math.max(0, Math.min(lim, l));
      if (!rtl()) return val;
      return detectModel() ? -val : lim - val;
    }
    let st = null;
    bar.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      barMoved = 0;
      st = { x: e.touches[0].clientX, expected: bar.scrollLeft, logical: toLogical(bar.scrollLeft), native: false };
    }, { passive: true });
    bar.addEventListener('touchmove', (e) => {
      if (!st || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - st.x;
      if (Math.abs(dx) < 6) return;
      // if the browser moved it somewhere we did not put it, it is panning natively: leave it alone
      if (Math.abs(bar.scrollLeft - st.expected) > 1) st.native = true;
      barMoved = Math.abs(dx);
      if (st.native) return;
      if (e.cancelable) e.preventDefault();
      bar.scrollLeft = toLeft(st.logical - dx);   // thumb drags left -> later tools come in
      st.expected = bar.scrollLeft;
    }, { passive: false });
    bar.addEventListener('touchend', () => { st = null; });
    bar.addEventListener('touchcancel', () => { st = null; });
    // a swipe must not also count as a tap on the tool underneath
    bar.addEventListener('click', (e) => {
      if (barMoved > 12) { e.stopPropagation(); e.preventDefault(); barMoved = 0; }
    }, true);
  })();

  UI.onImageLoaded = function () {
    $('#empty').hidden = true;
    $('#toolbar').hidden = false;
    setToolbarVar();
    const cmpBtn = $('#btnCompare');
    if (cmpBtn) cmpBtn.hidden = false;
    $('#btnSave').disabled = false;
    G.Panels.close();
    G.Tools.stopCrop();
    G.Render.preview();
    $('#btnUndo').disabled = true;
    $('#btnRedo').disabled = true;
  };

  UI.afterRender = function () {
    if (G.Tools && G.UI.panel === 'crop') G.Tools.refreshCrop();
    if (G.Frame && G.Frame.refresh) G.Frame.refresh();
  };

  function openFilePicker() { $('#fileInput').click(); }

  function handleFiles(files) {
    const f = files && files[0];
    if (!f) return;
    const po = document.getElementById('pickOverlay');
    if (po) po.hidden = true;
    G.Core.busy(true, 'بفتح الصورة…');
    G.Core.loadFile(f).then(() => {
      G.Core.busy(false);
      if (S.img) G.Core.toast('الصورة اتفتحت');
    }).catch(() => {
      G.Core.busy(false);
      G.Core.toast('مش قادر أفتح الصورة دي');
    });
  }

  /* ---------- export ---------- */
  function savePanel() {
    const { w, h } = G.Core.outSize();
    const html = G.Panels.open('save', 'حفظ الصورة', `
      <div class="seg" id="fmtSeg">
        <button data-f="image/jpeg" class="on">JPG</button>
        <button data-f="image/png">PNG</button>
      </div>
      <div id="qWrap">${'<div class="row"><label class="lbl" for="sl_q">جودة<b id="sl_q_v">92</b></label><input type="range" id="sl_q" min="50" max="100" step="1" value="92"></div>'}</div>
      <p class="hint">الحجم النهائي: ${w} × ${h} بكسل — بالدقة الكاملة.</p>
      <div class="grid2" style="margin-top:8px">
        <button class="btn" id="doSave">حفظ</button>
        <button class="btn ghost" id="doShare">مشاركة</button>
      </div>`);
    let type = 'image/jpeg';
    const q = html.querySelector('#sl_q');
    html.querySelectorAll('#fmtSeg button').forEach(b => b.onclick = () => {
      type = b.dataset.f;
      html.querySelectorAll('#fmtSeg button').forEach(x => x.classList.toggle('on', x === b));
      html.querySelector('#qWrap').hidden = type !== 'image/jpeg';
    });
    if (q) q.addEventListener('input', () => html.querySelector('#sl_q_v').textContent = q.value);
    html.querySelector('#doSave').onclick = () => exportNow(type, q ? q.value / 100 : 0.92, false);
    html.querySelector('#doShare').onclick = () => exportNow(type, q ? q.value / 100 : 0.92, true);
  }

  async function exportNow(type, quality, share) {
    if (!S.img) return;
    G.Core.busy(true, 'بجهّز الصورة…');
    await G.Core.nextFrame();
    try {
      const { blob, w, h } = await G.Render.toBlob(type, quality);
      const ext = type === 'image/png' ? 'png' : 'jpg';
      const name = (S.name || 'imageforge') + '-forge.' + ext;
      const file = new File([blob], name, { type });
      if (share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
        G.Core.busy(false);
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 8000);
      G.Core.busy(false);
      G.Core.toast('اتحفظت ' + w + '×' + h);
    } catch (e) {
      G.Core.busy(false);
      G.Core.toast('فشل الحفظ — جرّب صورة أصغر');
    }
  }

  /* ---------- wiring ---------- */
  function init() {
    const tools = {
      crop: G.Panels.cropPanel, straighten: G.Panels.straightenPanel, resize: G.Panels.resizePanel,
      adjust: G.Panels.adjustPanel, filters: G.Panels.filtersPanel, text: G.Panels.textPanel,
      draw: G.Panels.drawPanel, shapes: G.Panels.shapesPanel, detail: G.Panels.detailPanel,
      layers: G.Panels.layersPanel, select: G.Panels.selectPanel, retouch: G.Panels.retouchPanel, zoom: G.Panels.zoomPanel,
      cutout: G.Panels.cutoutPanel,
      gradient: G.Panels.gradientPanel
    };
    $$('.tool').forEach(b => b.onclick = () => {
      if (!b.dataset.tool) return;
      if (!S.img) { openFilePicker(); return; }
      const t = b.dataset.tool;
      if (G.UI.panel === t) { G.Panels.close(); return; }
      G.Tools.stopCrop();
      tools[t]();
    });

    $('#lensLink').onclick = () => { location.href = 'lens.html'; };
    $('#btnOpen').onclick = openFilePicker;
    $('#btnCamera2').onclick = () => G.Cam.open();
    $('#btnCamera').onclick = () => G.Cam.open();
    $('#fileInput').onchange = (e) => { handleFiles(e.target.files); e.target.value = ''; };
    /* press and hold "قبل" to see the photo before any edit */
    const cmp = $('#btnCompare');
    if (cmp) {
      const showOrig = (e) => { e.preventDefault(); G.UI.compare = true; G.Render.preview(); };
      const showEdit = () => { if (G.UI.compare) { G.UI.compare = false; G.Render.preview(); } };
      cmp.addEventListener('pointerdown', showOrig);
      cmp.addEventListener('pointerup', showEdit);
      cmp.addEventListener('pointercancel', showEdit);
      cmp.addEventListener('pointerleave', showEdit);
    }

    $('#btnUndo').onclick = () => G.Core.undo();
    $('#btnRedo').onclick = () => G.Core.redo();
    $('#btnSave').onclick = () => { if (S.img) savePanel(); };

    /* ---- ?pick=1 : the lens page sends him here to choose his own photo ---- */
    const pickOverlay = $('#pickOverlay');
    const wantPick = /[?&]pick=1/.test(location.search);
    const hidePick = () => { if (pickOverlay) pickOverlay.hidden = true; };
    if (pickOverlay) {
      $('#pickChoose').onclick = () => openFilePicker();
      $('#pickCamera').onclick = () => { hidePick(); G.Cam.open(); };
      $('#pickLens').onclick = () => { location.href = 'lens.html'; };
      pickOverlay.addEventListener('click', (e) => { if (e.target === pickOverlay) hidePick(); });
      if (wantPick && !S.img) pickOverlay.hidden = false;
    }

    /* sheet dragging lives in panels.js (wireSheetDrag) */
    $('#panel').addEventListener('click', (e) => {
      if (e.target.id === 'panel' ) G.Panels.close();
    });

    // camera chrome
    $('#camClose').onclick = () => G.Cam.close();
    $('#camShutter').onclick = () => G.Cam.shoot();
    $('#camFlip').onclick = () => G.Cam.toggleFacing();
    $('#camEdit').onclick = () => G.Cam.editPanel();
    $('#camImport').onclick = () => { G.Cam.close(); openFilePicker(); };

    // drag and drop
    let depth = 0;
    const hint = $('#dropHint');
    window.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; if (hint) hint.hidden = false; });
    window.addEventListener('dragover', (e) => { e.preventDefault(); });
    window.addEventListener('dragleave', (e) => { e.preventDefault(); depth--; if (depth <= 0 && hint) hint.hidden = true; });
    window.addEventListener('drop', (e) => {
      e.preventDefault(); depth = 0; if (hint) hint.hidden = true;
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
    });

    // paste
    window.addEventListener('paste', (e) => {
      const items = e.clipboardData && e.clipboardData.files;
      if (items && items.length) handleFiles(items);
    });

    // keyboard
    window.addEventListener('keydown', (e) => {
      const meta = e.ctrlKey || e.metaKey;
      if (meta && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? G.Core.redo() : G.Core.undo(); }
      else if (meta && e.key.toLowerCase() === 'y') { e.preventDefault(); G.Core.redo(); }
      else if (meta && e.key.toLowerCase() === 's') { e.preventDefault(); if (S.img) savePanel(); }
      else if (e.key === 'Escape') { if (G.UI.panel) G.Panels.close(); }
    });

    G.Tools.bindAll ? G.Tools.bindAll() : G.Tools.bindCanvas();
    G.Core.updateHistBtns();
    takeLensHandoff();

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  /* a photo shot on lens.html arrives here as a data URL in sessionStorage */
  function takeLensHandoff() {
    let data = null;
    try { data = sessionStorage.getItem('forge_lens'); } catch (e) { return; }
    if (!data) return;
    try { sessionStorage.removeItem('forge_lens'); } catch (e) {}
    G.Core.busy(true, 'بفتح صورة العدسة…');
    fetch(data).then(r => r.blob()).then(blob => {
      G.Core.busy(false);
      handleFiles([new File([blob], 'lens.jpg', { type: blob.type || 'image/jpeg' })]);
    }).catch(() => {
      G.Core.busy(false);
      G.Core.toast('مش قادر أفتح صورة العدسة');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
