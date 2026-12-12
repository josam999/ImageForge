/* ImageForge — wiring. */
(function (G) {
  'use strict';
  const { S } = G.Core;
  const $ = G.$, $$ = G.$$;

  const UI = G.UI = G.UI || {};

  /* the toolbar is wider than a phone screen. It scrolls natively (overflow-x:auto +
     touch-action:pan-x): no script moves it, because a hand-driven scrollLeft gets the
     RTL axis wrong on some phones. All that is left is a guard so a swipe that scrolled
     the strip does not also count as a tap on the tool under the thumb. */
  let barMoved = 0;
  function setToolbarVar() {
    const bar = $('#toolbar');
    const h = bar.hidden ? 0 : Math.round(bar.getBoundingClientRect().height);
    document.documentElement.style.setProperty('--toolbarh', h + 'px');
  }
  window.addEventListener('resize', setToolbarVar);
  /* the strip changes height when the labels wrap or the safe area changes, and the
     panel and the compare pill are positioned from --toolbarh, so keep it exact. */
  (function watchToolbar() {
    const bar = $('#toolbar');
    if (!bar || typeof ResizeObserver === 'undefined') return;
    new ResizeObserver(setToolbarVar).observe(bar);
  })();
  /* a resize or a phone rotation changes the room the photo has, so refit it */
  window.addEventListener('resize', () => { if (G.Render && G.Render.preview) G.Render.preview(); });
  /* the stage itself changes size when the sheet opens, is dragged taller, or the phone
     turns, and a photo fitted to the old box then hangs over the controls. Refit whenever
     the box the photo is drawn into changes, not only when the window does. */
  (function watchStage() {
    const st = $('#stage');
    if (!st || typeof ResizeObserver === 'undefined') return;
    let last = '';
    new ResizeObserver(() => {
      const k = st.clientWidth + 'x' + st.clientHeight;
      if (k === last) return;
      last = k;
      if (G.Render && G.Render.preview) G.Render.preview();
    }).observe(st);
  })();
  (function toolbarSwipeGuard() {
    const bar = $('#toolbar');
    if (!bar) return;
    let sx = 0, sy = 0, tracking = false;
    bar.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      tracking = true;
      barMoved = 0;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
    }, { passive: true });
    bar.addEventListener('touchmove', (e) => {
      if (!tracking || e.touches.length !== 1) return;
      const d = Math.abs(e.touches[0].clientX - sx) + Math.abs(e.touches[0].clientY - sy);
      if (d > barMoved) barMoved = d;
    }, { passive: true });
    bar.addEventListener('touchend', () => { tracking = false; });
    bar.addEventListener('touchcancel', () => { tracking = false; });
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
    const auto = $('#btnAuto');
    if (auto) auto.disabled = false;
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
    if (G.Save) { G.Save.noteSource(f); G.Save.hideBar(); }
    const po = document.getElementById('pickOverlay');
    if (po) po.hidden = true;
    G.Core.busy(true, 'بفتح الصورة…');
    G.Core.loadFile(f).then(() => {
      G.Core.busy(false);
      if (S.img) {
        // a cut-off JPEG opens anyway, so the warning has to be the last word, not the first
        if (S.truncated) G.Core.toast('الملف ده ناقص أو تالف — الصورة اتفتحت، بس ممكن تكون مش كاملة. لو تقدر تجيب النسخة الأصلية يبقى أحسن.', 5200);
        else G.Core.toast('الصورة اتفتحت');
      }
    }).catch(() => {
      G.Core.busy(false);
      G.Core.toast('مش قادر أفتح الصورة دي — الأداة بتفتح JPG وPNG وWEBP', 3200, 2);
    });
  }

  /* ---------- export ---------- */
  /* The download name comes from whatever the photo was called, and a phone will hand over
     names with slashes, quotes, control characters or two hundred characters in them. A
     slash makes some browsers refuse the download or invent a folder, and a long Arabic name
     blows past the 255-byte limit of most filesystems because each letter is two bytes. So:
     drop path separators and reserved characters, trim trailing dots and spaces, and keep the
     stem short enough that the extension still fits. */
  function safeFileName(raw) {
    let n = String(raw == null ? '' : raw);
    n = n.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
    n = n.replace(/^[. ]+|[. ]+$/g, '');
    if (n.length > 60) n = n.slice(0, 60).replace(/[. ]+$/g, '');
    return n || 'imageforge';
  }

  function savePanel() {
    const out = G.Core.outSize();
    const longest = Math.max(out.w, out.h);
    /* a phone needs the photo at phone sizes: a 12MP file is slow to send and
       WhatsApp shrinks it anyway, so offer the two sizes people actually share */
    const sizes = [{ v: 0, name: 'الأصلي' }];
    [2048, 1080].forEach((v) => { if (longest > v + 40) sizes.push({ v, name: String(v) }); });
    let maxSide = 0;
    const finalSize = () => {
      if (!maxSide || longest <= maxSide) return { w: out.w, h: out.h };
      const k = maxSide / longest;
      return { w: Math.max(1, Math.round(out.w * k)), h: Math.max(1, Math.round(out.h * k)) };
    };
    const html = G.Panels.open('save', 'حفظ الصورة', `
      <div class="seg" id="fmtSeg">
        <button data-f="image/jpeg" class="on">JPG</button>
        <button data-f="image/png">PNG</button>
      </div>
      <div id="qWrap"><div class="row"><label class="lbl" for="sl_q">جودة<b id="sl_q_v">92</b></label><input type="range" id="sl_q" min="50" max="100" step="1" value="92"></div></div>
      <div class="seg" id="sizeSeg" style="margin-top:8px">
        ${sizes.map((s, i) => `<button data-s="${s.v}" class="${i === 0 ? 'on' : ''}">${s.name}</button>`).join('')}
      </div>
      <p class="hint" id="sizeHint">الحجم النهائي: ${out.w} × ${out.h} بكسل — بالدقة الكاملة.</p>
      <div class="grid2" style="margin-top:8px">
        <button class="btn" id="doSave">حفظ</button>
        <button class="btn ghost" id="doShare">مشاركة</button>
      </div>`);
    let type = 'image/jpeg';
    const q = html.querySelector('#sl_q');
    const hint = html.querySelector('#sizeHint');
    const paintHint = () => {
      const s = finalSize();
      hint.textContent = 'الحجم النهائي: ' + s.w + ' × ' + s.h + ' بكسل' + (maxSide && longest > maxSide ? ' — مصغّر للمشاركة.' : ' — بالدقة الكاملة.');
    };
    html.querySelectorAll('#fmtSeg button').forEach(b => b.onclick = () => {
      type = b.dataset.f;
      html.querySelectorAll('#fmtSeg button').forEach(x => x.classList.toggle('on', x === b));
      html.querySelector('#qWrap').hidden = type !== 'image/jpeg';
    });
    html.querySelectorAll('#sizeSeg button').forEach(b => b.onclick = () => {
      maxSide = parseInt(b.dataset.s, 10) || 0;
      html.querySelectorAll('#sizeSeg button').forEach(x => x.classList.toggle('on', x === b));
      paintHint();
    });
    if (q) q.addEventListener('input', () => html.querySelector('#sl_q_v').textContent = q.value);
    html.querySelector('#doSave').onclick = () => exportNow(type, q ? q.value / 100 : 0.92, false, maxSide);
    html.querySelector('#doShare').onclick = () => exportNow(type, q ? q.value / 100 : 0.92, true, maxSide);
  }

  async function exportNow(type, quality, share, maxSide) {
    if (!S.img) return;
    G.Core.busy(true, 'بجهّز الصورة…');
    await G.Core.nextFrame();
    try {
      const { blob, w, h } = await G.Render.toBlob(type, quality, maxSide);
      const ext = type === 'image/png' ? 'png' : 'jpg';
      const name = safeFileName(S.name) + '-forge.' + ext;
      const file = new File([blob], name, { type });
      if (share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: name });
        } catch (e) {
          /* closing the share sheet without sending is not a failed save: say nothing
             instead of telling the reader to try a smaller picture */
          if (e && e.name === 'AbortError') { G.Core.busy(false); return; }
          throw e;
        }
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
      G.Core.toast('فشل الحفظ — جرّب صورة أصغر', 3600, 2);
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
      if (t === 'draw') { G.Tools.drawMode(true); return; }
      if (G.UI.drawMode) G.Tools.drawMode(false);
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
    const auto = $('#btnAuto');
    if (auto) auto.onclick = () => {
      if (!S.img) { openFilePicker(); return; }
      const r = G.Panels.autoEnhance();
      if (!r.ok) { G.Core.toast(r.why || 'مش قادر أحسّن الصورة دي'); return; }
      if (G.UI.panel === 'adjust') G.Panels.adjustPanel();
      G.Core.toast('تحسين تلقائي — تقدر تظبطه من «تعديل»');
    };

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

    /* the text tool paints on a canvas, which falls back silently while a web font
       is still loading: warm both faces now, then re-fit the lines already placed */
    if (document.fonts && document.fonts.load) {
      Promise.all([
        document.fonts.load('400 40px "IF Kufi"', 'ابجد'),
        document.fonts.load('400 40px "IF Mono"', 'abc123')
      ]).then(() => { if (G.Panels && G.Panels.refitText) G.Panels.refitText(); })
        .catch(() => {});
    }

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

/* reloading or closing the tab throws away the photo and the edits: make the browser ask first */
window.addEventListener('beforeunload', (ev) => {
  if (window.Core && Core.S && Core.S.layers && Core.S.layers.length && (!window.Save || Save.isDirty())) {
    ev.preventDefault(); ev.returnValue = ''; return '';
  }
});
