/* ImageForge — local autosave: keeps the project in this browser's IndexedDB so a
   refresh, a closed tab or a phone killing the browser does not lose the work.
   Nothing leaves the device. */
(function (G) {
  'use strict';
  const DB = 'imageforge', STORE = 'proj', KEY = 'last', DEBOUNCE = 1400;
  let timer = 0, dirty = false, saving = false, warned = false, warnedAt = 0;
  /* Two tabs share one record, so the second tab's autosave silently replaced the first
     tab's work and neither said anything. Each tab now stamps what it writes and the
     losing tab says so out loud instead of finding out after a reload. */
  const TAB = Math.random().toString(36).slice(2);
  let tabWarned = false;
  let srcBlob = null, srcBlobFor = null;

  let lastWritten = 0;
  const core = () => G.Core;
  const S = () => G.Core.S;

  function openDb() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error('no indexeddb')); return; }
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { try { r.result.createObjectStore(STORE); } catch (e) {} };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error || new Error('idb'));
      r.onblocked = () => rej(new Error('idb blocked'));
    });
  }
  function idbPut(rec) {
    return openDb().then((d) => new Promise((res, rej) => {
      const t = d.transaction(STORE, 'readwrite');
      t.objectStore(STORE).put(rec, KEY);
      t.oncomplete = () => res(true);
      t.onerror = () => rej(t.error || new Error('put'));
      t.onabort = () => rej(t.error || new Error('abort'));
    }));
  }
  function idbGet() {
    return openDb().then((d) => new Promise((res, rej) => {
      const t = d.transaction(STORE, 'readonly');
      const q = t.objectStore(STORE).get(KEY);
      q.onsuccess = () => res(q.result || null);
      q.onerror = () => rej(q.error || new Error('get'));
    }));
  }
  function idbDel() {
    return openDb().then((d) => new Promise((res) => {
      const t = d.transaction(STORE, 'readwrite');
      t.objectStore(STORE).delete(KEY);
      t.oncomplete = () => res(true);
      t.onerror = () => res(false);
    }));
  }

  /* PNG, not webp: the restored pixels have to be the same pixels, and a lossy
     re-encode would shift every value a little on every save. */
  const toBlob = (cv) => new Promise((res) => {
    try { cv.toBlob((b) => res(b || null), 'image/png'); } catch (e) { res(null); }
  });
  const blobToCanvas = (b) => new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas');
      cv.width = img.naturalWidth || img.width;
      cv.height = img.naturalHeight || img.height;
      cv.getContext('2d').drawImage(img, 0, 0);
      URL.revokeObjectURL(img.src);
      res(cv);
    };
    img.onerror = () => rej(new Error('decode'));
    img.src = URL.createObjectURL(b);
  });

  function warnOnce(e) {
    /* Once per failure burst, not once per session: a warning shown an hour ago is not a
       reason to stay silent now, and the person is still editing believing it is saved. */
    const now = Date.now();
    if (warned && now - warnedAt < 120000) return;
    warned = true;
    warnedAt = now;
    const msg = /quota|Quota|storage/i.test(String(e && e.message))
      ? 'مساحة التخزين على الجهاز مليانة، فمش قادر أحفظ نسخة احتياطية. نزّل الصورة عشان متضيعش.'
      : 'المتصفح مش سامح بالتخزين المحلي (وضع خاص؟) فمش قادر أحفظ نسخة احتياطية. نزّل الصورة عشان متضيعش.';
    if (core() && core().toast) core().toast(msg, 4200, 3);
  }

  function noteSource(file) { srcBlob = file || null; srcBlobFor = null; }

  async function sourceBlob() {
    const s = S();
    if (srcBlob && srcBlobFor === s.img) return srcBlob;
    if (srcBlob && !srcBlobFor) { srcBlobFor = s.img; return srcBlob; }
    const cv = document.createElement('canvas');
    cv.width = s.srcW; cv.height = s.srcH;
    cv.getContext('2d').drawImage(s.img, 0, 0);
    const b = await toBlob(cv);
    srcBlob = b; srcBlobFor = s.img;
    return b;
  }

  function schedule() {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(() => { save().catch((e) => warnOnce(e)); }, DEBOUNCE);
  }
  const isDirty = () => dirty;

  async function save() {
    const s = S();
    if (!s || !s.img) return;
    if (saving) { schedule(); return; }
    saving = true;
    try {
      const src = await sourceBlob();
      if (!src) { saving = false; return; }
      const rec = {
        v: 1, ts: Date.now(), srcW: s.srcW, srcH: s.srcH, src,
        doc: {
          rot90: s.rot90, flipH: s.flipH, flipV: s.flipV, angle: s.angle,
          crop: s.crop, resize: s.resize, adj: s.adj, filterId: s.filterId,
          ann: s.ann, activeId: s.activeId
        },
        layers: [], masks: {}, sel: null
      };
      for (const l of s.layers) {
        const cv = core().layerCanvas(l.id);
        const meta = {
          id: l.id, name: l.name, kind: l.kind, opacity: l.opacity, blend: l.blend,
          visible: l.visible, strokes: l.strokes || [], mask: !!l.mask,
          maskOn: l.maskOn !== false, tf: l.tf || null
        };
        if (cv) meta.png = await toBlob(cv);
        rec.layers.push(meta);
      }
      if (s.masks) for (const id of Object.keys(s.masks)) {
        const b = await toBlob(s.masks[id]);
        if (b) rec.masks[id] = b;
      }
      if (s.sel && s.sel.canvas) {
        const b = await toBlob(s.sel.canvas);
        if (b) rec.sel = { png: b, active: !!s.sel.active };
      }
      if (dirty) badge('بيتحفظ…', 'busy');
      if (!tabWarned) {
        try {
          const cur = await idbGet();
          if (cur && cur.tab && cur.tab !== TAB && (cur.ts || 0) > (lastWritten || 0)) {
            tabWarned = true;
            core().toast('الصفحة دي مفتوحة في تاب تاني — الحفظ في التاب التاني أقدم من شغلك هنا. اقفل التاب الزيادة عشان شغلك ميضيعش', 4200);
          }
        } catch (e) { /* the check is a courtesy, never a reason to fail a save */ }
      }
      rec.tab = TAB;
      await idbPut(rec);
      lastWritten = rec.ts;
      warned = false;
      dirty = false;
      badge('محفوظ على جهازك');
    } catch (e) { dirty = true; warnOnce(e); }
    finally { saving = false; }
  }

  async function restore(rec) {
    const C = core(), s = C.S;
    const bmp = await createImageBitmap(rec.src);
    C.setImage(bmp);
    const d = rec.doc || {};
    s.rot90 = d.rot90 || 0; s.flipH = !!d.flipH; s.flipV = !!d.flipV; s.angle = d.angle || 0;
    s.crop = d.crop || null; s.resize = d.resize || null;
    s.adj = Object.assign({}, G.Presets.ZERO, d.adj || {});
    s.filterId = d.filterId || 'none';
    s.ann = Array.isArray(d.ann) ? d.ann : []; s.selId = null;
    for (const a of s.ann) { if (a && a.type === 'text') a.font = C.normFont(a.font); }
    s.layers = []; s.canvases = {}; s.masks = {};
    for (const m of rec.layers || []) {
      s.layers.push({
        id: m.id, name: m.name, kind: m.kind, opacity: m.opacity, blend: m.blend,
        visible: m.visible !== false, strokes: m.strokes || [], mask: !!m.mask,
        maskOn: m.maskOn !== false, tf: m.tf || null
      });
      if (m.png) { try { s.canvases[m.id] = await blobToCanvas(m.png); } catch (e) {} }
    }
    if (!s.layers.length) s.layers = [C.baseLayer()];
    s.activeId = (d.activeId && s.layers.some((l) => l.id === d.activeId)) ? d.activeId : s.layers[s.layers.length - 1].id;
    for (const id of Object.keys(rec.masks || {})) { try { s.masks[id] = await blobToCanvas(rec.masks[id]); } catch (e) {} }
    if (rec.sel && rec.sel.png) { try { s.sel = { canvas: await blobToCanvas(rec.sel.png), active: !!rec.sel.active }; } catch (e) {} }
    C.resetHistory();
    if (G.Render && G.Render.preview) G.Render.preview();
    if (G.UI && G.UI.onImageLoaded) G.UI.onImageLoaded();
    dirty = false;
  }

  function when(ts) {
    const d = new Date(ts || Date.now());
    const now = new Date();
    const same = d.toDateString() === now.toDateString();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    return same ? 'النهارده ' + hm : (d.getDate() + '/' + (d.getMonth() + 1) + ' ' + hm);
  }

  function hideBar() { const b = document.getElementById('restoreBar'); if (b) b.remove(); }

  function showBar(rec) {
    hideBar();
    const bar = document.createElement('div');
    bar.id = 'restoreBar';
    bar.style.cssText = 'position:fixed;left:8px;right:8px;top:58px;z-index:90;display:flex;align-items:center;gap:8px;' +
      'padding:8px 10px;border-radius:14px;background:rgba(16,19,26,.97);border:1px solid rgba(255,255,255,.16);' +
      'box-shadow:0 10px 26px rgba(0,0,0,.55);font-size:13px;color:#eef1f6;direction:rtl';
    const label = document.createElement('span');
    label.style.cssText = 'flex:1;line-height:1.35';
    label.textContent = 'فيه مشروع محفوظ من ' + when(rec.ts) + ' — نكمّل؟';
    const go = document.createElement('button');
    go.textContent = 'استكمال';
    go.style.cssText = 'padding:9px 14px;border-radius:10px;border:0;background:#ff7a1a;color:#14181f;font-weight:700;font-size:13px';
    const nw = document.createElement('button');
    nw.textContent = 'ابدأ جديد';
    nw.style.cssText = 'padding:9px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.22);background:transparent;color:#eef1f6;font-size:13px';
    go.addEventListener('click', () => {
      hideBar();
      if (core().busy) core().busy(true, 'برجّع المشروع…');
      restore(rec).then(() => { if (core().busy) core().busy(false); core().toast('رجعت آخر مشروع'); })
        .catch(() => { if (core().busy) core().busy(false); core().toast('مش قادر أرجّع المشروع المحفوظ'); });
    });
    nw.addEventListener('click', () => { hideBar(); idbDel(); srcBlob = null; srcBlobFor = null; dirty = false; });
    bar.appendChild(label); bar.appendChild(go); bar.appendChild(nw);
    document.body.appendChild(bar);
  }

  function boot() {
    idbGet().then((rec) => {
      if (rec && rec.src && rec.layers && rec.layers.length) { showBar(rec); dirty = false; }
    }).catch(() => {});
  }

  /* a phone can kill the browser at any moment: write the pending change out
     as soon as the page is hidden instead of waiting for the debounce */
  function flush() {
    if (!dirty) return;
    clearTimeout(timer);
    save().catch(() => {});
  }
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  /* a quiet badge so he can see that the work is on the device */
  function badge(text, tone) {
    if (document.getElementById('restoreBar')) return;   /* the restore bar owns that strip */
    let el = document.getElementById('saveBadge');
    if (!el) {
      el = document.createElement('div');
      el.id = 'saveBadge';
      el.style.cssText = 'position:fixed;left:8px;top:62px;z-index:80;pointer-events:none;' +
        'font-size:11px;letter-spacing:.2px;padding:3px 9px;border-radius:9px;background:rgba(16,19,26,.9);' +
        'border:1px solid rgba(255,255,255,.12);transition:opacity .35s;opacity:0';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.color = tone === 'busy' ? '#ffb27a' : '#8fe0a8';
    el.style.opacity = '1';
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.opacity = '0'; }, tone === 'busy' ? 4000 : 1300);
  }

  G.Save = { schedule, save, restore, noteSource, isDirty, boot, showBar, hideBar, idbGet, idbDel, flush, badge };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 400));
  else setTimeout(boot, 400);
})(window);
